import { z } from '@bernard/contracts/config'
import { HandoffName } from '@bernard/contracts/ids'
import type { StepRequest } from '@bernard/orchestrator/step/step'
import { aStepRequest } from '@bernard/testing/step'
import { describe, expect, it } from 'vitest'
import { copilotDriver } from './driver.ts'
import { copilotModels } from './models.ts'

const skillsDir = '.github/skills'

const driver = copilotDriver({
  skillsDir,
  models: { deep: 'opus-x' },
  env: { ghToken: 'token' },
  handoffs: {
    validate: { performance: z.array(z.strictObject({ endpoint: z.string(), p95ms: z.number() })) },
  },
})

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

const message = (content: string, parentToolCallId?: string) =>
  JSON.stringify({ type: 'assistant.message', data: { content, toolRequests: [], parentToolCallId } })

/** A `--output-format json` session whose last message is `last`. */
const session = (last: string, exitCode = 0) =>
  [
    JSON.stringify({ type: 'user.message', data: { content: 'Run the skill.' } }),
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
      copilotDriver({ skillsDir, env: { ghToken: 'token' }, handoffs: {}, ...options })

    it('leaves the session default without a tier and without an override', () => {
      const plain = withModels({ models: { deep: 'gpt-deep' } })
      expect(plain.command(request)).not.toContain('--model')
      expect(plain.model(request)).toBeUndefined()
    })

    it('maps the tier through the configured Copilot models', () => {
      const models = copilotModels({ models: { copilot: { deep: 'gpt-deep' } } })
      expect(modelOf(withModels({ models }).command(deep))).toBe('gpt-deep')
    })

    it("leaves the session default for a tier Copilot's models do not map", () => {
      const models = copilotModels({ models: { copilot: { deep: 'gpt-deep' } } })
      expect(withModels({ models }).command({ ...deep, tier: 'fast' })).not.toContain('--model')
      expect(withModels({ models: copilotModels({ models: {} }) }).command(deep)).not.toContain('--model')
    })

    it("lets the run's override win over the tier", () => {
      const overridden = withModels({ model: 'gpt-x', models: { deep: 'gpt-deep' } })
      expect(modelOf(overridden.command(deep))).toBe('gpt-x')
      expect(overridden.model(deep)).toBe('gpt-x')
    })
  })
  it("names the skill's file and carries its schema, the overlay's fields included", () => {
    const command = driver.command(request)
    expect(command.slice(0, 2)).toEqual(['copilot', '-p'])
    expect(command).toContain('--trust-folder')
    const prompt = command[2] ?? ''
    expect(prompt).toContain('.github/skills/checks/SKILL.md')
    const schema = JSON.parse(prompt.slice(prompt.lastIndexOf('```json') + 7, prompt.lastIndexOf('```')))
    expect(schema.required).toEqual(['outcome', 'handoff'])
    expect(schema.properties.handoff.required).toEqual(['checks', 'criteria', 'findings', 'performance'])
  })

  it("names the skill's file in the team's folder when Copilot runs on another harness's files", () => {
    const onClaudeFiles = copilotDriver({
      skillsDir: '.claude/skills',
      env: { ghToken: 'token' },
      models: {},
      handoffs: {},
    })
    const prompt = onClaudeFiles.command(request)[2] ?? ''
    expect(prompt).toContain('read `.claude/skills/checks/SKILL.md`')
    expect(prompt).not.toContain('.github/skills')
  })

  it('answers with the default handoff when no handoff has the name the request carries', () => {
    const unnamed = { ...request, handoff: HandoffName.parse('checks') }
    const prompt = driver.command(unnamed)[2] ?? ''
    const schema = JSON.parse(prompt.slice(prompt.lastIndexOf('```json') + 7, prompt.lastIndexOf('```')))
    expect(schema.properties.handoff.required).toEqual(['summary'])
  })

  it('passes only the GitHub credentials to the session', () => {
    expect(driver.environment()).toEqual({ GH_TOKEN: 'token' })
    expect(() => copilotDriver({ skillsDir, env: {}, models: {}, handoffs: {} }).environment()).toThrow(
      /COPILOT_GITHUB_TOKEN/,
    )
  })

  it('passes one token alone, in the order Copilot reads them', () => {
    const env = { copilotToken: 'copilot', ghToken: 'gh', githubToken: 'github' }
    expect(copilotDriver({ skillsDir, env, models: {}, handoffs: {} }).environment()).toEqual({
      COPILOT_GITHUB_TOKEN: 'copilot',
    })
    const { copilotToken: _, ...withoutCopilot } = env
    expect(copilotDriver({ skillsDir, env: withoutCopilot, models: {}, handoffs: {} }).environment()).toEqual({
      GH_TOKEN: 'gh',
    })
    expect(
      copilotDriver({ skillsDir, env: { githubToken: 'github', ghToken: '' }, models: {}, handoffs: {} }).environment(),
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
