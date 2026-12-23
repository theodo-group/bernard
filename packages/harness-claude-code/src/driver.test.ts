import { z } from '@bernard/contracts/config'
import { HandoffName } from '@bernard/contracts/ids'
import type { StepRequest } from '@bernard/orchestrator/step/step'
import { aLaunch, aStepRequest } from '@bernard/testing/step'
import { describe, expect, it } from 'vitest'
import { claudeCodeDriver, vertexRegions } from './driver.ts'
import { claudeCodeModels } from './models.ts'

const handoffs = {
  validate: { performance: z.array(z.strictObject({ endpoint: z.string(), p95ms: z.number() })) },
}

const driver = claudeCodeDriver({ models: { deep: 'opus-x' }, env: { apiKey: 'key' }, handoffs })

const request = aStepRequest()

const launch = aLaunch()

const folder = 'tmp/factory/steps/review--validate-1'

const outcome = { result: 'passed', decisions: [] }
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
      expect(plain.command(request, { launch, folder })).not.toContain('--model')
      expect(plain.model(request)).toBeUndefined()
    })

    it("maps the tier through Claude Code's models, a configured one winning", () => {
      expect(modelOf(withModels({ models: claudeCodeModels({ models: {} }) }).command(deep, { launch, folder }))).toBe(
        'opus',
      )
      const configured = claudeCodeModels({ models: { claudeCode: { deep: 'opus-4' } } })
      expect(modelOf(withModels({ models: configured }).command(deep, { launch, folder }))).toBe('opus-4')
    })

    it("lets the run's override win over the tier", () => {
      const overridden = withModels({ model: 'sonnet', models: claudeCodeModels({ models: {} }) })
      expect(modelOf(overridden.command(deep, { launch, folder }))).toBe('sonnet')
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
      expect(plain.command(deep, { launch, folder })).not.toContain('--effort')
      expect(plain.effort(deep)).toBeUndefined()
      expect(withEfforts().command(request, { launch, folder })).not.toContain('--effort')
    })

    it("passes the tier's effort when the step has none", () => {
      const tiered = withEfforts({ deep: 'xhigh' })
      expect(effortOf(tiered.command(deep, { launch, folder }))).toBe('xhigh')
      expect(tiered.effort(deep)).toBe('xhigh')
    })

    it("lets the step's effort win over its tier's", () => {
      const tiered = withEfforts({ deep: 'xhigh' })
      expect(effortOf(tiered.command({ ...deep, effort: 'low' }, { launch, folder }))).toBe('low')
      expect(tiered.effort({ ...deep, effort: 'low' })).toBe('low')
    })

    it('passes the step effort of a step without a tier', () => {
      expect(effortOf(withEfforts().command({ ...request, effort: 'max' }, { launch, folder }))).toBe('max')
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
      const command = withModel({ model: 'opus' }).command(request, { launch, folder })
      expect(flagOf(command, '--permission-mode')).toBe('auto')
      expect(flagOf(command, '--permission-prompts')).toBe('none')
      expect(command).not.toContain('--dangerously-skip-permissions')
      expect(command).not.toContain('--settings')
    })

    it('runs every model in auto mode, none skips permissions', () => {
      const trusted = ['Source control: github.com/acme']
      for (const model of [undefined, 'sonnet', 'opus', 'claude-sonnet-4-5']) {
        const command = withModel({ ...(model === undefined ? {} : { model }), trusted }).command(request, {
          launch,
          folder,
        })
        expect(flagOf(command, '--permission-mode')).toBe('auto')
        expect(flagOf(command, '--permission-prompts')).toBe('none')
        expect(command).not.toContain('--dangerously-skip-permissions')
      }
    })

    it("adds the project's trusted infrastructure to the classifier's defaults", () => {
      const command = withModel({ trusted: ['Source control: github.com/acme'] }).command(request, { launch, folder })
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
  })

  it('refuses to start a session without a token, an API key or Vertex, naming the three', () => {
    for (const env of [{}, { useVertex: '0', vertexProject: 'acme-ai' }, { region: 'global' }]) {
      expect(() => claudeCodeDriver({ env, models: {}, handoffs: {} }).environment()).toThrow(
        'set CLAUDE_CODE_OAUTH_TOKEN, ANTHROPIC_API_KEY or CLAUDE_CODE_USE_VERTEX for the sessions',
      )
    }
  })

  it('passes each Vertex setting set, the model regions and the model pins, and none unset', () => {
    const vertex = claudeCodeDriver({
      env: {
        useVertex: '1',
        vertexProject: 'acme-ai',
        region: 'global',
        googleCredentials: '/keys/acme.json',
        opusModel: 'claude-opus-5-5',
        sonnetModel: 'claude-sonnet-5-5',
        haikuModel: 'claude-haiku-4-5',
        autoModeModel: 'claude-sonnet-5-5',
        regions: { VERTEX_REGION_CLAUDE_HAIKU_4_5: 'us-east5' },
      },
      models: {},
      handoffs: {},
    })

    expect(vertex.environment()).toEqual({
      CLAUDE_CODE_USE_VERTEX: '1',
      ANTHROPIC_VERTEX_PROJECT_ID: 'acme-ai',
      CLOUD_ML_REGION: 'global',
      GOOGLE_APPLICATION_CREDENTIALS: '/keys/acme.json',
      ANTHROPIC_DEFAULT_OPUS_MODEL: 'claude-opus-5-5',
      ANTHROPIC_DEFAULT_SONNET_MODEL: 'claude-sonnet-5-5',
      ANTHROPIC_DEFAULT_HAIKU_MODEL: 'claude-haiku-4-5',
      CLAUDE_CODE_AUTO_MODE_MODEL: 'claude-sonnet-5-5',
      VERTEX_REGION_CLAUDE_HAIKU_4_5: 'us-east5',
      CLAUDE_CODE_DISABLE_BACKGROUND_TASKS: '1',
    })
  })

  it('passes the base URL of a Vertex proxy, leaving the region unset', () => {
    const vertex = claudeCodeDriver({
      env: { useVertex: '1', vertexProject: 'acme-ai', vertexBaseUrl: 'https://vertex.acme.internal' },
      models: {},
      handoffs: {},
    })

    expect(vertex.environment()).toEqual({
      CLAUDE_CODE_USE_VERTEX: '1',
      ANTHROPIC_VERTEX_PROJECT_ID: 'acme-ai',
      ANTHROPIC_VERTEX_BASE_URL: 'https://vertex.acme.internal',
      CLAUDE_CODE_DISABLE_BACKGROUND_TASKS: '1',
    })
  })

  it('reads the model regions of a source, leaving out the empty ones and the other variables', () => {
    expect(
      vertexRegions({
        VERTEX_REGION_CLAUDE_HAIKU_4_5: 'us-east5',
        VERTEX_REGION_CLAUDE_OPUS_5_5: '',
        VERTEX_REGION_CLAUDE_SONNET_5_5: undefined,
        CLOUD_ML_REGION: 'global',
        MY_VERTEX_REGION_X: 'eu',
      }),
    ).toEqual({ VERTEX_REGION_CLAUDE_HAIKU_4_5: 'us-east5' })
  })

  describe('launch', () => {
    const reviewer = {
      name: 'review-tests',
      description: 'Reviews the tests.',
      tools: ['read' as const, 'find' as const, 'ls' as const],
      model: 'fast' as const,
      prompt: 'Judge the tests.',
    }
    const agentsOf = (command: string[]) => command[command.indexOf('--agents') + 1]

    it('passes the prompt last, after the end of the flags, so that a leading dash is no flag', () => {
      const command = driver.command(request, { launch: aLaunch({ prompt: '--help me check the ticket' }), folder })
      expect(command.slice(-2)).toEqual(['--', '--help me check the ticket'])
      expect(command.indexOf('--json-schema')).toBeLessThan(command.indexOf('--'))
      expect(command.indexOf('--append-system-prompt')).toBeLessThan(command.indexOf('--'))
    })

    it('gives the session the decision threshold of its launch in the common instruction', () => {
      const command = driver.command(request, {
        launch: aLaunch({ decisionThreshold: 'Log every assumption.' }),
        folder,
      })
      expect(command[command.indexOf('--append-system-prompt') + 1]).toContain(
        'the question, the choice you made and why. Log every assumption.',
      )
    })

    it('passes no agents to a step without subagents', () => {
      expect(driver.command(request, { launch, folder })).not.toContain('--agents')
      expect(driver.files?.(launch)).toEqual({})
    })

    it("passes the subagents as the session's agents, their tools and tier mapped to Claude Code's", () => {
      const command = driver.command(request, { launch: aLaunch({ subagents: [reviewer] }), folder })
      expect(JSON.parse(agentsOf(command) ?? '')).toEqual({
        'review-tests': { description: 'Reviews the tests.', prompt: 'Judge the tests.', tools: ['Read', 'Glob'] },
      })
      const deep = driver.command(request, { launch: aLaunch({ subagents: [{ ...reviewer, model: 'deep' }] }), folder })
      expect(JSON.parse(agentsOf(deep) ?? '')['review-tests'].model).toBe('opus-x')
      const { tools: _, model: __, ...bare } = reviewer
      expect(
        JSON.parse(agentsOf(driver.command(request, { launch: aLaunch({ subagents: [bare] }), folder })) ?? ''),
      ).toEqual({
        'review-tests': { description: 'Reviews the tests.', prompt: 'Judge the tests.' },
      })
    })

    it("passes each subagent its tier's effort when the config maps one", () => {
      const effortful = claudeCodeDriver({
        env: { apiKey: 'key' },
        handoffs: {},
        models: { deep: 'opus-x' },
        efforts: { deep: 'high' },
      })
      const agents = JSON.parse(
        agentsOf(
          effortful.command(request, {
            launch: aLaunch({
              subagents: [
                { ...reviewer, model: 'deep' },
                { ...reviewer, name: 'review-quality' },
              ],
            }),
            folder,
          }),
        ) ?? '',
      )
      expect(agents['review-tests']).toMatchObject({ model: 'opus-x', effort: 'high' })
      expect(agents['review-quality']).not.toHaveProperty('effort')
    })

    it("writes large agents to a file in the attempt's folder, past what one argument holds", () => {
      const large = aLaunch({ subagents: [{ ...reviewer, prompt: 'x'.repeat(70 * 1024) }] })
      const command = driver.command(request, { launch: large, folder })
      expect(agentsOf(command)).toBe('tmp/factory/steps/review--validate-1/agents.json')
      const files = driver.files?.(large) ?? {}
      expect(Object.keys(files)).toEqual(['agents.json'])
      expect(JSON.parse(files['agents.json'] ?? '')['review-tests'].prompt).toHaveLength(70 * 1024)
    })
  })

  it("constrains the session with its step's schema, the overlay's fields included", () => {
    const command = driver.command(request, { launch, folder })
    const schema = JSON.parse(command[command.indexOf('--json-schema') + 1] ?? '')
    expect(schema.required).toEqual(['outcome', 'handoff'])
    expect(schema.properties.handoff.required).toEqual(['checks', 'criteria', 'findings', 'performance'])
  })

  it('answers with the default handoff when no handoff has the name the request carries', () => {
    const unnamed = { ...request, handoff: HandoffName.parse('checks') }
    const bare = driver.command(unnamed, { launch, folder })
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
