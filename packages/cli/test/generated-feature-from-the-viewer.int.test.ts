import { chmodSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { FeatureName } from '@bernard/contracts/ids'
import { describe, expect, it, type TestContext } from 'vitest'
import { lockOf, takeFeature } from '#cli/lock.ts'
import type { CreateRecordReads } from '#cli/records/port.ts'
import type { CreateRunHost } from '#cli/runners/run-host.ts'
import { branchRecordReads } from './helpers/branch-records.ts'
import { cliProject } from './helpers/cli-project.ts'
import { commitRecordsOnRemote } from './helpers/records-on-remote.ts'
import { checkoutHost, killRunServer } from './helpers/run-sessions.ts'
import { actionsOn } from './helpers/viewer-actions.ts'

const PIPELINE = `{
  upstream: { start: 'plan', steps: { plan: { prompt: 'plan', onPass: 'tickets' }, tickets: { prompt: 'tickets', onPass: 'DELIVER' } } },
  downstream: { start: 'report', steps: { report: { prompt: 'report', onPass: 'DONE' } } },
  delivery: { graphs: { ticket: { start: 'build', steps: { build: { prompt: 'build', onPass: 'report' }, report: { prompt: 'report', onPass: 'DONE' } } } } },
}`

const OVERLAY = (defaultPipeline: string) => ({
  config: `export default {
  harness: 'claude-code',
  project: { name: 'Acme' },
  adapters: { forge: { type: 'github' }, runner: { type: 'local' } },
  defaultPipeline: '${defaultPipeline}',
}
`,
  pipelines: `export default { pipelines: {
  feature: ${PIPELINE},
  nightly: { feature: 'generated', ...${PIPELINE} },
} }
`,
})

const NOW = Date.parse('2026-12-23T23:30:00.000Z')

async function viewerOf(
  { onTestFinished }: Pick<TestContext, 'onTestFinished'>,
  {
    defaultPipeline = 'feature',
    createRecordReads,
    createRunHost,
    isRefusal,
  }: {
    defaultPipeline?: string
    createRunHost?: CreateRunHost
    createRecordReads?: CreateRecordReads
    isRefusal?: (error: unknown) => error is Error
  } = {},
) {
  const project = cliProject(OVERLAY(defaultPipeline), onTestFinished)
  onTestFinished(() => killRunServer(project.cwd))
  const started = join(project.root, 'started.txt')
  const bernard = join(project.root, 'bernard.sh')
  writeFileSync(bernard, `#!/bin/sh\necho "$@" >> '${started}'\n`)
  chmodSync(bernard, 0o755)
  const actions = await actionsOn(project, {
    now: () => NOW,
    ...(createRecordReads !== undefined && { createRecordReads }),
    ...(createRunHost !== undefined && { createRunHost }),
    ...(isRefusal !== undefined && { isRefusal }),
    bernard: [bernard],
    env: {
      PATH: `${project.claude.bin}:/usr/local/bin:/usr/bin:/bin`,
      HOME: project.root,
      CLAUDE_CODE_OAUTH_TOKEN: 'token',
    },
  })
  const sessions = () =>
    readFileSync(started, { encoding: 'utf8', flag: 'a+' })
      .split('\n')
      .filter((line) => line !== '')
  return { project, actions, sessions }
}

describe.concurrent('a run launched from the viewer with no feature', { timeout: 60_000 }, () => {
  it("lists the pipelines whose feature is generated, the project's and the core's", async (context) => {
    const { actions } = await viewerOf(context)

    expect(actions.pipelines).toEqual({
      names: ['feature', 'nightly', 'optimise', 'maintenance'],
      defaultPipeline: 'feature',
      generated: ['nightly', 'optimise', 'maintenance'],
    })
  })

  it('starts a generated pipeline under its name and the date, and lists the launch under it', async (context) => {
    const { actions, sessions } = await viewerOf(context)

    const result = await actions.run({ launch: 'nightly', pipeline: 'nightly', fresh: false })

    expect(result).toEqual({ started: 'nightly-2026-12-23' })
    expect(actions.launches([])).toEqual([expect.objectContaining({ id: 'nightly', feature: 'nightly-2026-12-23' })])
    expect(sessions()).toEqual([expect.stringMatching(/^run nightly-2026-12-23 -p nightly --foreground/)])
  })

  it('names the run -2 when the name of the day already has a record', async (context) => {
    const { project, actions, sessions } = await viewerOf(context)
    commitRecordsOnRemote(project.cwd, {
      files: { 'docs/features/nightly-2026-12-23/.pipeline/feature/log.jsonl': '{}\n' },
      message: 'the first run of the day',
    })

    const result = await actions.run({ launch: 'second', pipeline: 'nightly', fresh: false })

    expect(result).toEqual({ started: 'nightly-2026-12-23-2' })
    expect(sessions()).toEqual([expect.stringMatching(/^run nightly-2026-12-23-2 -p nightly /)])
  })

  it('names two launches sent at once -2 for the second, though neither has a record yet', async (context) => {
    const { actions, sessions } = await viewerOf(context)

    const results = await Promise.all([
      actions.run({ launch: 'first', pipeline: 'nightly', fresh: false }),
      actions.run({ launch: 'second', pipeline: 'nightly', fresh: false }),
    ])

    expect(results).toEqual([{ started: 'nightly-2026-12-23' }, { started: 'nightly-2026-12-23-2' }])
    expect(sessions().map((line) => line.split(' ')[1])).toEqual(['nightly-2026-12-23', 'nightly-2026-12-23-2'])
  })

  it('starts a launch with a given feature while a generated launch waits on its records', async (context) => {
    let reads = 0
    const stalled = new Promise<never>(() => undefined)
    const { actions, sessions } = await viewerOf(context, {
      createRecordReads: (...args) => {
        if (reads++ === 0) {
          return { ...branchRecordReads(...args), read: () => stalled, tickets: () => stalled }
        }
        return branchRecordReads(...args)
      },
    })

    void actions.run({ launch: 'stalled', pipeline: 'nightly', fresh: false })
    const result = await actions.run({
      launch: 'given',
      feature: FeatureName.parse('invoices'),
      pipeline: 'nightly',
      fresh: false,
    })

    expect(result).toEqual({ started: 'invoices' })
    expect(sessions()).toEqual([expect.stringMatching(/^run invoices -p nightly /)])
  })

  it('names the run -2 when the name of the day is held by a running process', async (context) => {
    const { project, actions } = await viewerOf(context)
    const lock = lockOf({ root: project.cwd, scratch: 'tmp/factory' }, FeatureName.parse('nightly-2026-12-23'))
    context.onTestFinished(takeFeature(lock, { refused: () => 'taken' }))

    expect(await actions.run({ launch: 'second', pipeline: 'nightly', fresh: false })).toEqual({
      started: 'nightly-2026-12-23-2',
    })
  })

  it('names the run -2 when the name of the day is held by a process on the run host', async (context) => {
    const held = FeatureName.parse('nightly-2026-12-23')
    const { project, actions } = await viewerOf(context, {
      createRunHost: async (_, options) => ({
        ...checkoutHost(project.cwd, { bernard: options.bernard, env: options.env }),
        driver: async () => (options.feature === held ? { pid: 4242, since: '2026-12-23T09:00:00.000Z' } : undefined),
      }),
    })

    expect(await actions.run({ launch: 'second', pipeline: 'nightly', fresh: false })).toEqual({
      started: 'nightly-2026-12-23-2',
    })
  })

  it('refuses it, with the reason, when the records cannot be read to name the run', async (context) => {
    const { actions, sessions } = await viewerOf(context, {
      createRecordReads: () => {
        throw new Error('the records adapter `mongodb` needs a replica set')
      },
    })

    expect(await actions.run({ launch: 'broken', pipeline: 'nightly', fresh: false })).toEqual({
      refused: 'the records adapter `mongodb` needs a replica set',
      why: 'refused',
    })
    expect(sessions()).toEqual([])
  })

  it('names the next launch after a naming that failed, which fails nothing else', async (context) => {
    let reads = 0
    const { actions } = await viewerOf(context, {
      createRecordReads: (...args) => {
        if (reads++ === 0) {
          throw new Error('the records adapter `mongodb` needs a replica set')
        }
        return branchRecordReads(...args)
      },
    })

    const first = await actions.run({ launch: 'first', pipeline: 'nightly', fresh: false })
    const second = await actions.run({ launch: 'second', pipeline: 'nightly', fresh: false })

    expect(first).toEqual({ refused: 'the records adapter `mongodb` needs a replica set', why: 'refused' })
    expect(second).toEqual({ started: 'nightly-2026-12-23' })
  })

  it('names the next launch the same after a launch refused once it was named', async (context) => {
    let reads = 0
    const { actions } = await viewerOf(context, {
      createRecordReads: (...args) => {
        if (reads++ === 1) {
          throw new Error('the records cannot be read to check the run')
        }
        return branchRecordReads(...args)
      },
    })

    const first = await actions.run({ launch: 'first', pipeline: 'nightly', fresh: false })
    const second = await actions.run({ launch: 'second', pipeline: 'nightly', fresh: false })

    expect(first).toEqual({ refused: 'the records cannot be read to check the run', why: 'refused' })
    expect(second).toEqual({ started: 'nightly-2026-12-23' })
  })

  it('names the next launch the same after a launch that failed with an error that is no refusal', async (context) => {
    let reads = 0
    const { actions } = await viewerOf(context, {
      isRefusal: (_error): _error is Error => false,
      createRecordReads: (...args) => {
        if (reads++ === 1) {
          throw new Error('git exploded')
        }
        return branchRecordReads(...args)
      },
    })

    await expect(actions.run({ launch: 'first', pipeline: 'nightly', fresh: false })).rejects.toThrow('git exploded')
    const second = await actions.run({ launch: 'second', pipeline: 'nightly', fresh: false })

    expect(second).toEqual({ started: 'nightly-2026-12-23' })
  })

  it('rethrows a naming that failed with an error that is no refusal', async (context) => {
    const { actions } = await viewerOf(context, {
      isRefusal: (_error): _error is Error => false,
      createRecordReads: () => {
        throw new Error('git exploded')
      },
    })

    await expect(actions.run({ launch: 'first', pipeline: 'nightly', fresh: false })).rejects.toThrow('git exploded')
  })

  it('keeps the name of a launch that started: the next launch is named -2', async (context) => {
    const { actions } = await viewerOf(context)

    const first = await actions.run({ launch: 'first', pipeline: 'nightly', fresh: false })
    const second = await actions.run({ launch: 'second', pipeline: 'nightly', fresh: false })

    expect(first).toEqual({ started: 'nightly-2026-12-23' })
    expect(second).toEqual({ started: 'nightly-2026-12-23-2' })
  })

  it('generates the name on the default pipeline when the request names none', async (context) => {
    const { actions } = await viewerOf(context, { defaultPipeline: 'nightly' })

    expect(await actions.run({ launch: 'default', fresh: false })).toEqual({ started: 'nightly-2026-12-23' })
  })

  it('refuses it on a pipeline whose feature is required, starting nothing', async (context) => {
    const { actions, sessions } = await viewerOf(context)

    const result = await actions.run({ launch: 'required', pipeline: 'feature', fresh: false })

    expect(result).toEqual({ refused: 'pipeline feature needs a feature: name the feature to run', why: 'refused' })
    expect(actions.launches([])).toEqual([])
    expect(sessions()).toEqual([])
  })

  it('refuses it on the default pipeline when its feature is required, whatever the client believes', async (context) => {
    const { actions, sessions } = await viewerOf(context)

    expect(await actions.run({ launch: 'default', fresh: false })).toEqual({
      refused: 'pipeline feature needs a feature: name the feature to run',
      why: 'refused',
    })
    expect(sessions()).toEqual([])
  })

  it('refuses it from scratch, on a generated pipeline too: there is nothing to restart', async (context) => {
    const { actions, sessions } = await viewerOf(context)

    expect(await actions.run({ launch: 'fresh', pipeline: 'nightly', fresh: true })).toEqual({
      refused: 'nothing to restart: starting from scratch needs the feature to restart',
      why: 'refused',
    })
    expect(sessions()).toEqual([])
  })

  it('refuses a pipeline the project does not declare', async (context) => {
    const { actions } = await viewerOf(context)

    expect(await actions.run({ launch: 'unknown', pipeline: 'weekly', fresh: false })).toEqual({
      refused: expect.stringContaining('"weekly" is not a declared pipeline'),
      why: 'refused',
    })
  })
})

describe('a run launched from the viewer with a feature', { timeout: 60_000 }, () => {
  it('starts it under the name it is given, on a generated pipeline too', async (context) => {
    const { actions, sessions } = await viewerOf(context)

    const result = await actions.run({
      launch: 'given',
      feature: FeatureName.parse('nightly-fixes'),
      pipeline: 'nightly',
      fresh: false,
    })

    expect(result).toEqual({ started: 'nightly-fixes' })
    expect(sessions()).toEqual([expect.stringMatching(/^run nightly-fixes -p nightly /)])
  })
})
