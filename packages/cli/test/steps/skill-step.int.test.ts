import type { HarnessDriver } from '@bernard/orchestrator/ports'
import type { StepRequest } from '@bernard/orchestrator/step/step'
import { splitStamp } from '@bernard/telemetry/log-stamp'
import { describe, expect, it } from 'vitest'
import { ReportedCrash } from '#cli/runners/runner.ts'
import { driver, localRunner, project, step } from '#cli-test/helpers/projects/local-project.ts'

const ANSWER = '{"outcome":{"result":"passed","decisions":[]},"handoff":{"summary":"done"}}'

describe('a skill step on the local runner', () => {
  it('stamps each readable line of the session in the attempt’s log', async () => {
    const { ready, events, log } = localRunner(project(), {
      session: { ...driver, command: () => ['sh', '-c', `echo hello; echo '${ANSWER}'`] },
    })
    const runner = await ready

    await runner.run(step())

    const start = events.find((event) => event.type === 'step.start')
    const logged = start?.type === 'step.start' ? await log(start.attemptId) : []
    expect(logged.map(splitStamp)).toEqual([
      { at: expect.stringMatching(/^\d{4}-\d{2}-\d{2}T[\d:.]+Z$/), line: 'hello' },
      { at: expect.any(String), line: ANSWER },
    ])
  })

  it("starts the session from the step's launch, with the files its command reads in the attempt's folder", async () => {
    const { ready, events, log } = localRunner(project(), {
      session: {
        ...driver,
        command: (_request, { launch, folder }) => [
          'sh',
          '-c',
          `printf '%s\\n' "$1"; cat "$2"; echo; echo '${ANSWER}'`,
          'sh',
          launch.prompt,
          `${folder}/agents.json`,
        ],
        files: () => ({ 'agents.json': `{"it's":"quoted"}` }),
      },
    })
    const runner = await ready

    await runner.run(step())

    const start = events.find((event) => event.type === 'step.start')
    const logged = start?.type === 'step.start' ? await log(start.attemptId) : []
    expect(logged.map((line) => splitStamp(line).line)).toEqual(['Check the ticket.', `{"it's":"quoted"}`, ANSWER])
  })

  describe('the model and the tier', () => {
    // A session that prints `model <id>` for each model it reports, then its answer.
    const reporting = (models: string[], fields: Partial<HarnessDriver> = {}): HarnessDriver => ({
      ...driver,
      command: () => ['sh', '-c', [...models.map((model) => `echo 'model ${model}'`), `echo '${ANSWER}'`].join('; ')],
      readable: (line) => (line.startsWith('model ') ? { model: line.slice('model '.length) } : { text: line }),
      ...fields,
    })
    const ran = async (session: HarnessDriver, request: Partial<StepRequest> = {}) => {
      const { ready, events } = localRunner(project(), { session })
      const runner = await ready
      const run = runner.run(step(request))
      const thrown = await run.then(
        () => undefined,
        (error: unknown) => error,
      )
      const start = events.find((event) => event.type === 'step.start')
      const end = events.find((event) => event.type === 'step.end')
      return { start, end, thrown }
    }

    it('records the last model the session reports on step.end', async () => {
      const { end } = await ran(reporting(['auto-picked', 'gpt-5.6-luna'], { model: () => 'resolved' }))

      expect(end).toMatchObject({ model: 'gpt-5.6-luna' })
    })

    it('records the model the driver resolved when the session reports none', async () => {
      const { end } = await ran(reporting([], { model: () => 'claude-opus-4-7' }))

      expect(end).toMatchObject({ model: 'claude-opus-4-7' })
    })

    it('carries the step’s tier on step.start and step.end', async () => {
      const { start, end } = await ran(reporting(['claude-opus-4-7']), { tier: 'deep' })

      expect(start).toMatchObject({ tier: 'deep' })
      expect(end).toMatchObject({ tier: 'deep', model: 'claude-opus-4-7' })
    })

    it('keeps the tier under an overriding model, which step.start carries and the reported model replaces on step.end', async () => {
      const { start, end } = await ran(reporting(['claude-sonnet-4-5-20250929'], { model: () => 'sonnet' }), {
        tier: 'deep',
      })

      expect(start).toMatchObject({ tier: 'deep', model: 'sonnet' })
      expect(end).toMatchObject({ tier: 'deep', model: 'claude-sonnet-4-5-20250929' })
    })

    it('carries the tier and the reported model in the session of a crash', async () => {
      const crashing = reporting(['claude-opus-4-7'], {
        model: () => 'opus',
        answer: () => {
          throw new Error('no answer')
        },
      })

      const { end, thrown } = await ran(crashing, { tier: 'deep' })

      expect(thrown).toBeInstanceOf(ReportedCrash)
      expect(thrown).toMatchObject({ session: { tier: 'deep', model: 'claude-opus-4-7' } })
      expect(end).toMatchObject({ error: expect.stringContaining('no answer'), tier: 'deep', model: 'claude-opus-4-7' })
    })

    it('gives step.start no model and no tier for a step with no tier and no override', async () => {
      const { start } = await ran(reporting(['claude-opus-4-7']))

      expect(JSON.parse(JSON.stringify(start))).not.toHaveProperty('model')
      expect(JSON.parse(JSON.stringify(start))).not.toHaveProperty('tier')
    })
  })
})
