import { existsSync, mkdirSync, readdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { FeatureName } from '@bernard/contracts/ids'
import type { Tracker } from '@bernard/contracts/tracker'
import { tempFolder } from '@bernard/testing/temp-folder'
import { describe, expect, it, vi } from 'vitest'
import { ConfigError } from '#cli/config.ts'
import { type RunOptions, run } from '#cli/run/run.ts'
import type { LaunchSlot } from '#cli/runners/working-copy/launch-queue.ts'
import { preflight } from '#cli/session/preflight.ts'
import { resume } from '#cli/session/resume.ts'

const SINCE = new Date().toISOString()

const PIPELINE = `{ upstream: { start: 'plan', steps: { plan: { prompt: 'Plan.', onPass: 'tickets' }, tickets: { prompt: 'Do the step.', onPass: 'DELIVER' } } }, downstream: { start: 'wrap-up', steps: { 'wrap-up': { segment: 'ready-for-review', exits: { ready: 'DONE' } } } }, delivery: { graphs: { ticket: { start: 'implement', steps: { implement: { prompt: 'Do the step.', onPass: 'report' }, report: { prompt: 'Do the step.', onPass: 'DONE' } } } } } }`

function project({ done = 'Done', defaultPipeline = 'main' }: { done?: string; defaultPipeline?: string | null } = {}) {
  const cwd = tempFolder('factory-run-')
  mkdirSync(join(cwd, '.factory'))
  writeFileSync(
    join(cwd, '.factory/factory.config.ts'),
    `export default { harness: 'claude-code', project: { name: 'Acme' }, adapters: { forge: { type: 'github' }, runner: { type: 'local' }, tracker: { type: 'jira', statuses: { done: '${done}' } } }${defaultPipeline === null ? '' : `, defaultPipeline: '${defaultPipeline}'`} }\n`,
  )
  writeFileSync(
    join(cwd, '.factory/pipelines.ts'),
    `export default { pipelines: { main: ${PIPELINE}, other: ${PIPELINE} } }\n`,
  )
  return cwd
}

const tracker: Tracker = {
  keyOf: (value) => (/^[A-Z]+-[0-9]+$/.test(value) ? value : undefined),
  featureOf: (key) => key.toLowerCase(),
  exists: async (key) => key === 'DATA-12',
  read: async (key) => ({ key, title: 'Export invoices', markdown: '' }),
  checkStatuses: async () => undefined,
  open: async () => ({ issues: [], partial: false }),
  move: async () => undefined,
  create: async () => 'DATA-99',
  link: async () => undefined,
}

const unopened = () => {
  throw new Error('the runner opened')
}

function optionsOf(cwd: string, { feature, pipeline }: { feature: string; pipeline?: string | undefined }): RunOptions {
  return {
    cwd,
    feature: FeatureName.parse(feature),
    ...(pipeline !== undefined && { pipeline }),
    env: {},
    adapterEnvs: [],
    createRunner: unopened,
    createRecords: unopened,
    createTelemetry: unopened,
    findStranded: unopened,
    createTracker: async (config) => ({
      ...tracker,
      checkStatuses: async () => {
        if (config?.statuses.done === 'Archived') {
          throw new ConfigError('unreachable status')
        }
      },
    }),
    log: () => undefined,
    upstreamDone: false,
    checked: false,
    handoffs: false,
    yes: false,
    resumeFlags: [],
  }
}

function heldProject() {
  const cwd = project()
  mkdirSync(join(cwd, 'tmp/factory/locks'), { recursive: true })
  writeFileSync(join(cwd, 'tmp/factory/locks/invoices.lock'), JSON.stringify({ pid: process.pid, since: SINCE }))
  return cwd
}

const HELD = `feature invoices is driven by process ${process.pid} since ${SINCE}: \`bernard attach invoices\` follows it, answer it from \`bernard status\` once it stalls`

describe('a run refused before it opens the runner, with nothing recorded', () => {
  it.each([
    {
      title: 'whose config maps a status the workflow never reaches',
      cwd: () => project({ done: 'Archived' }),
      feature: 'DATA-12',
      pipeline: undefined,
      error: 'unreachable status',
    },
    {
      title: 'from an issue the tracker project does not hold',
      cwd: () => project(),
      feature: 'DATA-99',
      pipeline: undefined,
      error: "the tracker issue DATA-99 is not an issue of the tracker's project",
    },
    {
      title: 'with no pipeline chosen, listing the declared ones',
      cwd: () => project({ defaultPipeline: null }),
      feature: 'DATA-12',
      pipeline: undefined,
      error:
        'no pipeline is chosen: pass --pipeline <name> or set defaultPipeline; the declared pipelines are "main", "other"',
    },
    {
      title: 'on an empty --pipeline instead of the default',
      cwd: () => project(),
      feature: 'DATA-12',
      pipeline: '',
      error: '"" is not a declared pipeline: the declared pipelines are "main", "other"',
    },
    {
      title: 'on a pipeline the config does not declare',
      cwd: () => project(),
      feature: 'DATA-12',
      pipeline: 'nope',
      error: '"nope" is not a declared pipeline: the declared pipelines are "main", "other"',
    },
  ])('refuses a run $title', async ({ cwd: make, feature, pipeline, error }) => {
    const cwd = make()
    await expect(run({ ...optionsOf(cwd, { feature, pipeline }), fresh: false })).rejects.toThrow(error)
    expect(existsSync(join(cwd, 'tmp'))).toBe(false)
    expect(existsSync(join(cwd, 'docs'))).toBe(false)
  })

  it.each([
    ['run', (cwd: string) => run({ ...optionsOf(cwd, { feature: 'invoices' }), fresh: false })],
    ['resume', (cwd: string) => resume(optionsOf(cwd, { feature: 'invoices' }))],
  ])('refuses to %s a feature another live process drives', async (_, start) => {
    const cwd = heldProject()
    await expect(start(cwd)).rejects.toThrow(HELD)
    expect(readdirSync(join(cwd, 'tmp/factory'))).toEqual(['locks'])
  })

  it.each(['run', 'resume'] as const)(
    'refuses to %s in a run session a feature another live process drives, before it checks the runner',
    async (command) => {
      const cwd = heldProject()
      await expect(
        preflight({
          ...optionsOf(cwd, { feature: 'invoices' }),
          command,
          checkRunner: unopened,
          createRunHost: unopened,
          createRecordReads: unopened,
          bernard: [],
        }),
      ).rejects.toThrow(HELD)
      expect(readdirSync(join(cwd, 'tmp/factory'))).toEqual(['locks'])
    },
  )

  describe('a launch slot', () => {
    const launched = (cwd: string, { createRunHost, slot }: { createRunHost: () => never; slot: LaunchSlot }) =>
      preflight({
        ...optionsOf(cwd, { feature: 'invoices' }),
        command: 'run',
        checkRunner: async () => undefined,
        createRunHost,
        createRecordReads: unopened,
        launchSlot: async () => slot,
        bernard: [],
      })

    it('is given back when the run host cannot be created', async () => {
      const slot = { handOver: vi.fn(), release: vi.fn() }

      await expect(
        launched(project(), {
          slot,
          createRunHost: () => {
            throw new Error('no run host')
          },
        }),
      ).rejects.toThrow('no run host')

      expect(slot.release).toHaveBeenCalledOnce()
      expect(slot.handOver).not.toHaveBeenCalled()
    })

    it('is not asked for when another process already drives the feature', async () => {
      const launchSlot = vi.fn()

      await expect(
        preflight({
          ...optionsOf(heldProject(), { feature: 'invoices' }),
          command: 'run',
          checkRunner: unopened,
          createRunHost: unopened,
          createRecordReads: unopened,
          launchSlot,
          bernard: [],
        }),
      ).rejects.toThrow(HELD)

      expect(launchSlot).not.toHaveBeenCalled()
    })

    it('lets the launch check again, while it waits, that no other process drives the feature', async () => {
      const cwd = project()
      let stillFree: () => void = () => undefined

      await expect(
        preflight({
          ...optionsOf(cwd, { feature: 'invoices' }),
          command: 'run',
          checkRunner: async () => undefined,
          createRunHost: unopened,
          createRecordReads: unopened,
          launchSlot: async (launch) => {
            stillFree = launch.stillFree
            throw new Error('stop here')
          },
          bernard: [],
        }),
      ).rejects.toThrow('stop here')
      expect(stillFree).not.toThrow()
      mkdirSync(join(cwd, 'tmp/factory/locks'), { recursive: true })
      writeFileSync(join(cwd, 'tmp/factory/locks/invoices.lock'), JSON.stringify({ pid: process.pid, since: SINCE }))

      expect(stillFree).toThrow(HELD)
    })
  })
})
