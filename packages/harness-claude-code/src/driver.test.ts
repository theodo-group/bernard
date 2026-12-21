import { z } from '@bernard/contracts/config'
import { HandoffName } from '@bernard/contracts/ids'
import type { StepRequest } from '@bernard/orchestrator/step/step'
import { aStepRequest } from '@bernard/testing/step'
import { describe, expect, it } from 'vitest'
import { claudeCodeDriver } from './driver.ts'
import { claudeCodeModels } from './models.ts'

const handoffs = {
  validate: { performance: z.array(z.strictObject({ endpoint: z.string(), p95ms: z.number() })) },
}

const driver = claudeCodeDriver({ models: { deep: 'opus-x' }, env: { apiKey: 'key' }, handoffs })

const request = aStepRequest()

const outcome = { result: 'passed', openQuestions: [] }
const handoff = {
  checks: { command: 'pnpm check', green: true },
  criteria: [
    { criterion: '1. The total applies the discount', tests: ['test/orders.test.ts › discount'], holds: true },
  ],
  findings: [],
  performance: [{ endpoint: 'GET /orders', p95ms: 120 }],
}

/** A `stream-json` session that ends with `answer` as its structured output. */
const session = (answer: unknown) =>
  [
    JSON.stringify({ type: 'system', subtype: 'init', session_id: 's1', model: 'sonnet', permissionMode: 'auto' }),
    JSON.stringify({ type: 'result', subtype: 'success', is_error: false, result: 'Done.', structured_output: answer }),
  ].join('\n')

describe('claude code driver', () => {
  describe('model', () => {
    const modelOf = (command: string[]) => command[command.indexOf('--model') + 1]
    const deep: StepRequest = { ...request, tier: 'deep' }
    const withModels = (options: { model?: string; models: Parameters<typeof claudeCodeDriver>[0]['models'] }) =>
      claudeCodeDriver({ env: { apiKey: 'key' }, handoffs: {}, ...options })

    it('leaves the session default without a tier and without an override', () => {
      const plain = withModels({ models: claudeCodeModels({ models: {} }) })
      expect(plain.command(request)).not.toContain('--model')
      expect(plain.model(request)).toBeUndefined()
    })

    it("maps the tier through Claude Code's models, a configured one winning", () => {
      expect(modelOf(withModels({ models: claudeCodeModels({ models: {} }) }).command(deep))).toBe('opus')
      const configured = claudeCodeModels({ models: { claudeCode: { deep: 'opus-4' } } })
      expect(modelOf(withModels({ models: configured }).command(deep))).toBe('opus-4')
    })

    it("lets the run's override win over the tier", () => {
      const overridden = withModels({ model: 'sonnet', models: claudeCodeModels({ models: {} }) })
      expect(modelOf(overridden.command(deep))).toBe('sonnet')
      expect(overridden.model(deep)).toBe('sonnet')
    })
  })
  describe('effort', () => {
    const effortOf = (command: string[]) => command[command.indexOf('--effort') + 1]
    const deep: StepRequest = { ...request, tier: 'deep' }
    const withEfforts = (efforts?: Parameters<typeof claudeCodeDriver>[0]['efforts']) =>
      claudeCodeDriver({ env: { apiKey: 'key' }, handoffs: {}, models: {}, ...(efforts && { efforts }) })

    it('passes none without an effort on the step or on its tier', () => {
      const plain = withEfforts({ fast: 'low' })
      expect(plain.command(deep)).not.toContain('--effort')
      expect(plain.effort(deep)).toBeUndefined()
      expect(withEfforts().command(request)).not.toContain('--effort')
    })

    it("passes the tier's effort when the step has none", () => {
      const tiered = withEfforts({ deep: 'xhigh' })
      expect(effortOf(tiered.command(deep))).toBe('xhigh')
      expect(tiered.effort(deep)).toBe('xhigh')
    })

    it("lets the step's effort win over its tier's", () => {
      const tiered = withEfforts({ deep: 'xhigh' })
      expect(effortOf(tiered.command({ ...deep, effort: 'low' }))).toBe('low')
      expect(tiered.effort({ ...deep, effort: 'low' })).toBe('low')
    })

    it('passes the step effort of a step without a tier', () => {
      expect(effortOf(withEfforts().command({ ...request, effort: 'max' }))).toBe('max')
    })
  })

  describe('permissions', () => {
    const flagOf = (command: string[], flag: string) => command[command.indexOf(flag) + 1]
    const withModel = (options: { model?: string; trusted?: string[] }) =>
      claudeCodeDriver({ env: { apiKey: 'key' }, handoffs, models: {}, ...options })
    const init = (permissionMode: string) =>
      JSON.stringify({ type: 'system', subtype: 'init', session_id: 's1', model: 'sonnet', permissionMode })
    const [, result = ''] = session({ outcome, handoff }).split('\n')

    it('runs a supported model in auto mode, where nothing waits for a prompt', () => {
      const command = withModel({ model: 'opus' }).command(request)
      expect(flagOf(command, '--permission-mode')).toBe('auto')
      expect(flagOf(command, '--permission-prompts')).toBe('none')
      expect(command).not.toContain('--dangerously-skip-permissions')
      expect(command).not.toContain('--settings')
    })

    it('runs every model in auto mode, none skips permissions', () => {
      const trusted = ['Source control: github.com/acme']
      for (const model of [undefined, 'sonnet', 'opus', 'claude-sonnet-4-5']) {
        const command = withModel({ ...(model === undefined ? {} : { model }), trusted }).command(request)
        expect(flagOf(command, '--permission-mode')).toBe('auto')
        expect(flagOf(command, '--permission-prompts')).toBe('none')
        expect(command).not.toContain('--dangerously-skip-permissions')
      }
    })

    it("adds the project's trusted infrastructure to the classifier's defaults", () => {
      const command = withModel({ trusted: ['Source control: github.com/acme'] }).command(request)
      expect(JSON.parse(flagOf(command, '--settings') ?? '')).toEqual({
        autoMode: { environment: ['$defaults', 'Source control: github.com/acme'] },
      })
    })

    it('fails a step whose session started in another mode than auto', () => {
      const output = [init('default'), result].join('\n')
      expect(() => withModel({}).answer(request, output)).toThrow(/permission mode "default", not "auto"/)
      expect(() => withModel({ model: 'claude-sonnet-4-5' }).answer(request, output)).toThrow(
        /permission mode "default", not "auto"/,
      )
    })

    it('reads the answer of a session that started in auto mode', () => {
      expect(withModel({}).answer(request, [init('auto'), result].join('\n'))).toEqual({ outcome, handoff })
    })

    it('names the denied actions of a session that gave no answer', () => {
      const unanswered = JSON.stringify({
        type: 'result',
        subtype: 'success',
        is_error: false,
        result: 'I could not push.',
        permission_denials: [{ tool_name: 'Bash', tool_use_id: 'toolu_1', tool_input: { command: 'rm -rf /' } }],
      })
      expect(() => withModel({}).answer(request, [init('auto'), unanswered].join('\n'))).toThrow(
        'the session gave no answer; denied: Bash {"command":"rm -rf /"}',
      )
    })

    it('names the denied actions of a session that failed', () => {
      const failed = JSON.stringify({
        type: 'result',
        is_error: true,
        result: 'Overloaded',
        permission_denials: [{ tool_name: 'WebFetch', tool_use_id: 'toolu_2', tool_input: { url: 'https://x.io' } }],
      })
      expect(() => withModel({}).answer(request, failed)).toThrow(
        'the session failed: Overloaded; denied: WebFetch {"url":"https://x.io"}',
      )
    })
  })

  it('passes the credentials alone, with the background tasks off', () => {
    expect(driver.environment()).toEqual({ ANTHROPIC_API_KEY: 'key', CLAUDE_CODE_DISABLE_BACKGROUND_TASKS: '1' })
    expect(() => claudeCodeDriver({ env: {}, models: {}, handoffs: {} }).environment()).toThrow(
      /CLAUDE_CODE_OAUTH_TOKEN or ANTHROPIC_API_KEY/,
    )
  })

  it("constrains the session with its step's schema, the overlay's fields included", () => {
    const command = driver.command(request)
    const schema = JSON.parse(command[command.indexOf('--json-schema') + 1] ?? '')
    expect(schema.required).toEqual(['outcome', 'handoff'])
    expect(schema.properties.handoff.required).toEqual(['checks', 'criteria', 'findings', 'performance'])
  })

  it('answers with the default handoff when no handoff has the name the request carries', () => {
    const unnamed = { ...request, handoff: HandoffName.parse('checks') }
    const bare = driver.command(unnamed)
    const schema = JSON.parse(bare[bare.indexOf('--json-schema') + 1] ?? '')
    expect(schema.properties.handoff.required).toEqual(['summary'])
  })

  it('reads the outcome and the handoff from the session’s answer', () => {
    expect(driver.answer(request, session({ outcome, handoff }))).toEqual({ outcome, handoff })
  })

  it("throws on an answer that does not match the step's schema: the run crashed", () => {
    const { performance: _, ...withoutPerformance } = handoff
    expect(() => driver.answer(request, session({ outcome, handoff: withoutPerformance }))).toThrow(
      /does not match the handoff "validate"[\s\S]*performance/,
    )
  })

  it('throws on a session that failed, even when its answer matches the schema', () => {
    const failed = session({ outcome, handoff }).replace(
      '"is_error":false,"result":"Done."',
      '"is_error":true,"result":"Overloaded"',
    )
    expect(() => driver.answer(request, failed)).toThrow(/the session failed: Overloaded/)
  })

  it('throws on a session that ended without a result', () => {
    const [init = ''] = session({ outcome, handoff }).split('\n')
    expect(() => driver.answer(request, init)).toThrow(/the session ended without a result/)
  })
})
