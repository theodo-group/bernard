import { z } from '@bernard/contracts/config'
import { HandoffName } from '@bernard/contracts/ids'
import type { StepRequest } from '@bernard/orchestrator/step/step'
import { aLaunch, aStepRequest } from '@bernard/testing/step'
import { describe, expect, it } from 'vitest'
import { copilotDriver } from './driver.ts'
import { copilotModels } from './models.ts'

const driver = copilotDriver({
  models: { deep: 'opus-x' },
  env: { ghToken: 'token' },
  handoffs: {
    validate: { performance: z.array(z.strictObject({ endpoint: z.string(), p95ms: z.number() })) },
  },
})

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

const message = (content: string, parentToolCallId?: string) =>
  JSON.stringify({ type: 'assistant.message', data: { content, toolRequests: [], parentToolCallId } })

/** A `--output-format json` session whose last message is `last`. */
const session = (last: string, exitCode = 0) =>
  [
    JSON.stringify({ type: 'user.message', data: { content: 'Run the step.' } }),
    message('Checking.'),
    last,
    message('```json\n{"not": "the answer"}\n```', 'call-1'),
    JSON.stringify({ type: 'result', exitCode, usage: { sessionDurationMs: 90000 } }),
  ].join('\n')

const answering = (answer: unknown) => message(`All green.\n\n\`\`\`json\n${JSON.stringify(answer)}\n\`\`\``)

describe('copilot driver', () => {
  describe('model', () => {
    const modelOf = (command: string[]) => command[command.indexOf('--model') + 1]
    const deep: StepRequest = { ...request, tier: 'deep' }
    const withModels = (options: { model?: string; models: Parameters<typeof copilotDriver>[0]['models'] }) =>
      copilotDriver({ env: { ghToken: 'token' }, handoffs: {}, ...options })

    it('leaves the session default without a tier and without an override', () => {
      const plain = withModels({ models: { deep: 'gpt-deep' } })
      expect(plain.command(request, { launch, folder })).not.toContain('--model')
      expect(plain.model(request)).toBeUndefined()
    })

    it('maps the tier through the configured Copilot models', () => {
      const models = copilotModels({ models: { copilot: { deep: 'gpt-deep' } } })
      expect(modelOf(withModels({ models }).command(deep, { launch, folder }))).toBe('gpt-deep')
    })

    it("leaves the session default for a tier Copilot's models do not map", () => {
      const models = copilotModels({ models: { copilot: { deep: 'gpt-deep' } } })
      expect(withModels({ models }).command({ ...deep, tier: 'fast' }, { launch, folder })).not.toContain('--model')
      expect(withModels({ models: copilotModels({ models: {} }) }).command(deep, { launch, folder })).not.toContain(
        '--model',
      )
    })

    it("lets the run's override win over the tier", () => {
      const overridden = withModels({ model: 'gpt-x', models: { deep: 'gpt-deep' } })
      expect(modelOf(overridden.command(deep, { launch, folder }))).toBe('gpt-x')
      expect(overridden.model(deep)).toBe('gpt-x')
    })
  })
  it("carries the step's prompt and its schema, the overlay's fields included", () => {
    const command = driver.command(request, { launch: aLaunch({ prompt: '- Check the ticket.' }), folder })
    expect(command.slice(0, 2)).toEqual(['copilot', '-p'])
    expect(command).toContain('--trust-folder')
    const prompt = command[2] ?? ''
    expect(prompt).toContain('<step>\n- Check the ticket.\n</step>')
    expect(prompt).not.toContain('\n<subagents>\n')
    const schema = JSON.parse(prompt.slice(prompt.lastIndexOf('```json') + 7, prompt.lastIndexOf('```')))
    expect(schema.required).toEqual(['outcome', 'handoff'])
    expect(schema.properties.handoff.required).toEqual(['checks', 'criteria', 'findings', 'performance'])
  })

  it('gives the session the decision threshold of its launch in the common instruction', () => {
    const command = driver.command(request, { launch: aLaunch({ decisionThreshold: 'Log every assumption.' }), folder })
    expect(command[2]).toContain('the question, the choice you made and why. Log every assumption.')
  })

  it('inlines each subagent, to launch as a general-purpose agent', () => {
    const reviewer = {
      name: 'review-tests',
      description: 'Reviews the tests.',
      tools: ['read' as const],
      model: 'fast' as const,
      prompt: 'Judge the tests.',
    }
    const prompt = driver.command(request, { launch: aLaunch({ subagents: [reviewer] }), folder })[2] ?? ''
    expect(prompt).toContain(
      '<subagents>\n<subagent name="review-tests">\n<description>Reviews the tests.</description>\n<prompt>\nJudge the tests.\n</prompt>\n</subagent>\n</subagents>',
    )
    expect(prompt).toContain('runs as a `general-purpose` agent')
    expect(driver.files).toBeUndefined()
  })

  it('answers with the default handoff when no handoff has the name the request carries', () => {
    const unnamed = { ...request, handoff: HandoffName.parse('checks') }
    const prompt = driver.command(unnamed, { launch, folder })[2] ?? ''
    const schema = JSON.parse(prompt.slice(prompt.lastIndexOf('```json') + 7, prompt.lastIndexOf('```')))
    expect(schema.properties.handoff.required).toEqual(['summary'])
  })

  it('passes only the GitHub credentials to the session', () => {
    expect(driver.environment()).toEqual({ GH_TOKEN: 'token' })
    expect(() => copilotDriver({ env: {}, models: {}, handoffs: {} }).environment()).toThrow(/COPILOT_GITHUB_TOKEN/)
  })

  it('passes one token alone, in the order Copilot reads them', () => {
    const env = { copilotToken: 'copilot', ghToken: 'gh', githubToken: 'github' }
    expect(copilotDriver({ env, models: {}, handoffs: {} }).environment()).toEqual({
      COPILOT_GITHUB_TOKEN: 'copilot',
    })
    const { copilotToken: _, ...withoutCopilot } = env
    expect(copilotDriver({ env: withoutCopilot, models: {}, handoffs: {} }).environment()).toEqual({
      GH_TOKEN: 'gh',
    })
    expect(
      copilotDriver({ env: { githubToken: 'github', ghToken: '' }, models: {}, handoffs: {} }).environment(),
    ).toEqual({
      GITHUB_TOKEN: 'github',
    })
  })

  it("reads the answer from the session's last message, not a subagent's", () => {
    expect(driver.answer(request, session(answering({ outcome, handoff })))).toEqual({ outcome, handoff })
  })

  it("throws on an answer that does not match the step's schema: the run crashed", () => {
    const { performance: _, ...withoutPerformance } = handoff
    expect(() => driver.answer(request, session(answering({ outcome, handoff: withoutPerformance })))).toThrow(
      /does not match the handoff "validate"[\s\S]*performance/,
    )
  })

  it('throws on a last message without a JSON answer', () => {
    expect(() => driver.answer(request, session(message('Done.')))).toThrow(/holds no JSON answer/)
  })

  it('reads the last ```json block of the message, and only it', () => {
    const earlier = `\`\`\`json\n${JSON.stringify({ outcome, handoff })}\n\`\`\``
    const last = `\`\`\`json\n${JSON.stringify({ outcome: { ...outcome, result: 'blocked', error: 'no access' }, handoff })}\n\`\`\``
    expect(driver.answer(request, session(message(`${earlier}\n\n${last}`))).outcome.result).toBe('blocked')
    expect(() => driver.answer(request, session(message(`${earlier}\n\n\`\`\`json\n{ broken\n\`\`\``)))).toThrow(
      /holds no JSON answer/,
    )
  })

  it('throws on an answer outside a ```json block', () => {
    expect(() => driver.answer(request, session(message(JSON.stringify({ outcome, handoff }))))).toThrow(
      /holds no JSON answer/,
    )
  })

  it('throws on a session that failed, even when its answer matches the schema', () => {
    expect(() => driver.answer(request, session(answering({ outcome, handoff }), 1))).toThrow(/exit code 1/)
  })

  it('throws on a session that ended without a result', () => {
    const [first = ''] = session(answering({ outcome, handoff })).split('\n')
    expect(() => driver.answer(request, first)).toThrow(/the session ended without a result/)
  })
})
