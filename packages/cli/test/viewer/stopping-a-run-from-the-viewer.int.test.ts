import { chmodSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { FeatureName } from '@bernard/contracts/ids'
import { tempFolder } from '@bernard/testing/temp-folder'
import { describe, expect, it, vi } from 'vitest'
import { type Holder, HolderUnknownError } from '#cli/processes/lock.ts'
import { RecordError } from '#cli/records/records.ts'
import type { CreateRunHost, RunSession } from '#cli/runners/run-host.ts'
import { cliProject } from '#cli-test/helpers/projects/cli-project.ts'
import { actionsOn } from '#cli-test/helpers/runs/viewer-actions.ts'

const CONFIG = {
  config: `export default {
  harness: 'claude-code',
  project: { name: 'Acme' },
  adapters: { forge: { type: 'github' }, runner: { type: 'local' } },
  defaultPipeline: 'main',
}
`,
  pipelines: `export default { pipelines: {
  main: {
    upstream: { start: 'plan', steps: { plan: { prompt: 'plan', onPass: 'tickets' }, tickets: { prompt: 'tickets', onPass: 'DELIVER' } } },
    downstream: { start: 'report', steps: { report: { prompt: 'report', onPass: 'DONE' } } }, delivery: { graphs: { ticket: { start: 'build', steps: { build: { command: 'true', onPass: 'report' }, report: { prompt: 'report', onPass: 'DONE' } } } } },
  },
} }
`,
}

const invoices = FeatureName.parse('invoices')

describe('the viewer stopping a feature no process drives', () => {
  it('refuses it as idle', async ({ onTestFinished }) => {
    const actions = await actionsOn(cliProject(CONFIG, onTestFinished))

    expect(await actions.stop({ feature: invoices })).toEqual({
      refused: 'no process drives feature invoices: its run ended or stopped',
      why: 'idle',
    })
  })

  it('signals no process for a stale lock', async ({ onTestFinished }) => {
    const project = cliProject(CONFIG, onTestFinished)
    const locks = join(project.cwd, 'tmp/factory/locks')
    mkdirSync(locks, { recursive: true })
    const gone = 2 ** 22 + 12_345
    writeFileSync(join(locks, 'invoices.lock'), JSON.stringify({ pid: gone, since: new Date().toISOString() }))
    const kill = vi.spyOn(process, 'kill')
    onTestFinished(() => kill.mockRestore())

    const result = await (await actionsOn(project)).stop({ feature: invoices })

    expect(result).toMatchObject({ why: 'idle' })
    expect(kill.mock.calls.filter(([pid, signal]) => pid === gone && signal === 'SIGTERM')).toEqual([])
  })

  it('signals no process whose pid was reused after the lock was taken', async ({ onTestFinished }) => {
    const project = cliProject(CONFIG, onTestFinished)
    const locks = join(project.cwd, 'tmp/factory/locks')
    mkdirSync(locks, { recursive: true })
    const since = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString()
    writeFileSync(join(locks, 'invoices.lock'), JSON.stringify({ pid: process.pid, since }))
    const kill = vi.spyOn(process, 'kill')
    onTestFinished(() => kill.mockRestore())

    const result = await (await actionsOn(project)).stop({ feature: invoices })

    expect(result).toMatchObject({ why: 'idle' })
    expect(kill.mock.calls.filter(([, signal]) => signal === 'SIGTERM')).toEqual([])
  })
})

describe('the viewer stopping a feature whose lock holder is alive when it is looked up', () => {
  const held = (onTestFinished: Parameters<typeof cliProject>[1]) => {
    const project = cliProject(CONFIG, onTestFinished)
    const locks = join(project.cwd, 'tmp/factory/locks')
    mkdirSync(locks, { recursive: true })
    writeFileSync(join(locks, 'invoices.lock'), JSON.stringify({ pid: process.pid, since: new Date().toISOString() }))
    return project
  }

  const holding = async (onTestFinished: Parameters<typeof cliProject>[1], code: string) => {
    const project = held(onTestFinished)
    const kill = vi.spyOn(process, 'kill').mockImplementation((_pid, signal) => {
      if (signal === 0) {
        return true
      }
      throw Object.assign(new Error(code), { code })
    })
    onTestFinished(() => kill.mockRestore())
    return { actions: await actionsOn(project), kill }
  }

  const withPs = (onTestFinished: Parameters<typeof cliProject>[1], ps: string | undefined) => {
    const bin = tempFolder('bernard-ps-')
    if (ps !== undefined) {
      writeFileSync(join(bin, 'ps'), ps)
      chmodSync(join(bin, 'ps'), 0o755)
    }
    vi.stubEnv('PATH', bin)
    onTestFinished(() => {
      vi.unstubAllEnvs()
    })
  }

  for (const code of ['ESRCH', 'EPERM']) {
    it(`sends it SIGTERM, and refuses it as idle when the signal fails with ${code}, the holder gone or not ours`, async ({
      onTestFinished,
    }) => {
      const { actions, kill } = await holding(onTestFinished, code)

      expect(await actions.stop({ feature: invoices })).toMatchObject({ why: 'idle' })
      expect(kill).toHaveBeenCalledWith(process.pid, 'SIGTERM')
    })
  }

  it('rethrows any other failure of the signal', async ({ onTestFinished }) => {
    const { actions } = await holding(onTestFinished, 'EIO')

    await expect(actions.stop({ feature: invoices })).rejects.toMatchObject({ code: 'EIO' })
  })

  it('refuses it, naming `ps`, and signals nothing, when `ps` fails to read the start time of the live holder', async ({
    onTestFinished,
  }) => {
    const actions = await actionsOn(held(onTestFinished))
    withPs(onTestFinished, '#!/bin/sh\nexit 1\n')
    const kill = vi.spyOn(process, 'kill')
    onTestFinished(() => kill.mockRestore())

    expect(await actions.stop({ feature: invoices })).toEqual({
      refused: expect.stringMatching(
        new RegExp(
          `^cannot tell whether process ${process.pid} still drives its feature: \`ps\` failed \\(.*\\), install it where bernard runs$`,
          's',
        ),
      ),
      why: 'unknown',
    })
    expect(kill.mock.calls.filter(([, signal]) => signal === 'SIGTERM')).toEqual([])
  })

  it('refuses it, naming `ps`, and signals nothing, when `ps` cannot run', async ({ onTestFinished }) => {
    const actions = await actionsOn(held(onTestFinished))
    withPs(onTestFinished, undefined)
    const kill = vi.spyOn(process, 'kill')
    onTestFinished(() => kill.mockRestore())

    expect(await actions.stop({ feature: invoices })).toEqual({
      refused: expect.stringContaining(`cannot tell whether process ${process.pid} still drives its feature: \`ps\``),
      why: 'unknown',
    })
    expect(kill.mock.calls.filter(([, signal]) => signal === 'SIGTERM')).toEqual([])
  })
})

const remoteDriver: Holder = { pid: 4242, since: '2026-12-03T09:00:00.000Z' }

const unused = () => {
  throw new Error('the viewer starts and follows no run session')
}

function runHost({
  driver = async () => undefined,
  stop = async () => undefined,
}: {
  driver?: (session: RunSession) => Promise<Holder | undefined>
  stop?: (session: RunSession) => Promise<Holder | undefined>
}) {
  const asked: string[] = []
  const stopped: string[] = []
  const createRunHost: CreateRunHost = async () => ({
    where: 'workspace invoices-plan',
    startRun: unused,
    attach: unused,
    driver: (session) => {
      asked.push(session.feature)
      return driver(session)
    },
    stop: (session) => {
      stopped.push(session.feature)
      return stop(session)
    },
  })
  return { createRunHost, asked, stopped }
}

describe('the viewer stopping a feature its run session drives on the run host', () => {
  it('stops the process of the run session, while the lock of this checkout is free', async ({ onTestFinished }) => {
    const { createRunHost, stopped } = runHost({ stop: async () => remoteDriver })
    const actions = await actionsOn(cliProject(CONFIG, onTestFinished), { createRunHost })

    expect(await actions.stop({ feature: invoices })).toEqual({ stopped: invoices, pid: 4242 })
    expect(stopped).toEqual([invoices])
  })

  it('refuses it as idle when no run session drives it there', async ({ onTestFinished }) => {
    const { createRunHost, stopped } = runHost({})
    const actions = await actionsOn(cliProject(CONFIG, onTestFinished), { createRunHost })

    expect(await actions.stop({ feature: invoices })).toEqual({
      refused: 'no process drives feature invoices: its run ended or stopped',
      why: 'idle',
    })
    expect(stopped).toEqual([invoices])
  })

  it('refuses it as unknown when the run host cannot tell who holds the lock', async ({ onTestFinished }) => {
    const { createRunHost } = runHost({
      stop: async () => {
        throw new HolderUnknownError('cannot tell whether process 4242 still drives its feature')
      },
    })
    const actions = await actionsOn(cliProject(CONFIG, onTestFinished), { createRunHost })

    expect(await actions.stop({ feature: invoices })).toEqual({
      refused: 'cannot tell whether process 4242 still drives its feature',
      why: 'unknown',
    })
  })

  it("stops the holder of this checkout's lock without asking the run host", async ({ onTestFinished }) => {
    const project = cliProject(CONFIG, onTestFinished)
    mkdirSync(join(project.cwd, 'tmp/factory/locks'), { recursive: true })
    writeFileSync(
      join(project.cwd, 'tmp/factory/locks/invoices.lock'),
      JSON.stringify({ pid: process.pid, since: new Date().toISOString() }),
    )
    const kill = vi.spyOn(process, 'kill').mockImplementation(() => true)
    onTestFinished(() => kill.mockRestore())
    const created: string[] = []
    const actions = await actionsOn(project, {
      createRunHost: async () => {
        created.push('created')
        throw new RecordError('feature invoices has no running workspace invoices-plan')
      },
    })

    expect(await actions.stop({ feature: invoices })).toEqual({ stopped: invoices, pid: process.pid })
    expect(kill).toHaveBeenCalledWith(process.pid, 'SIGTERM')
    expect(created).toEqual([])
  })

  it('refuses it as idle when the runner has no run host to follow', async ({ onTestFinished }) => {
    const actions = await actionsOn(cliProject(CONFIG, onTestFinished), {
      createRunHost: async () => {
        throw new RecordError('feature invoices has no running workspace invoices-plan')
      },
    })

    expect(await actions.stop({ feature: invoices })).toEqual({
      refused: 'no process drives feature invoices: its run ended or stopped',
      why: 'idle',
    })
  })
})

describe('the viewer asking which features a process drives', () => {
  it('lists a feature its run session drives on the run host, with no inbox', async ({ onTestFinished }) => {
    const { createRunHost } = runHost({ driver: async () => remoteDriver })
    const actions = await actionsOn(cliProject(CONFIG, onTestFinished), { createRunHost })

    expect(await actions.driven([invoices])).toEqual([{ feature: invoices, driver: remoteDriver, inbox: false }])
  })

  it('asks the run host once within 10 s, and again after', async ({ onTestFinished }) => {
    let now = 1_000_000
    const { createRunHost, asked } = runHost({ driver: async () => remoteDriver })
    const actions = await actionsOn(cliProject(CONFIG, onTestFinished), { createRunHost, now: () => now })

    await actions.driven([invoices])
    now += 9_999
    expect(await actions.driven([invoices])).toEqual([{ feature: invoices, driver: remoteDriver, inbox: false }])
    expect(asked).toEqual([invoices])
    now += 1
    await actions.driven([invoices])
    await vi.waitFor(() => expect(asked).toEqual([invoices, invoices]))
  })

  it('answers with what it remembers while the run host takes its time, asking it once', async ({ onTestFinished }) => {
    let now = 1_000_000
    let answer: (holder: Holder | undefined) => void = () => {}
    const slow = new Promise<Holder | undefined>((resolve) => {
      answer = resolve
    })
    let calls = 0
    const { createRunHost, asked } = runHost({ driver: async () => (calls++ === 0 ? remoteDriver : slow) })
    const actions = await actionsOn(cliProject(CONFIG, onTestFinished), { createRunHost, now: () => now })

    await actions.driven([invoices])
    now += 10_000
    const remembered = [{ feature: invoices, driver: remoteDriver, inbox: false }]
    expect(await actions.driven([invoices])).toEqual(remembered)
    await vi.waitFor(() => expect(asked).toEqual([invoices, invoices]))
    now += 10_000
    expect(await actions.driven([invoices])).toEqual(remembered)
    expect(asked).toEqual([invoices, invoices])

    answer(undefined)
    await vi.waitFor(async () => expect(await actions.driven([invoices])).toEqual([]))
  })

  it('remembers that no run session drives a feature as long as it remembers a driver', async ({ onTestFinished }) => {
    const { createRunHost, asked } = runHost({})
    const actions = await actionsOn(cliProject(CONFIG, onTestFinished), { createRunHost, now: () => 0 })

    expect(await actions.driven([invoices])).toEqual([])
    expect(await actions.driven([invoices])).toEqual([])
    expect(asked).toEqual([invoices])
  })

  it('asks the run host again once the viewer stopped the feature', async ({ onTestFinished }) => {
    const { createRunHost, asked } = runHost({ driver: async () => remoteDriver, stop: async () => remoteDriver })
    const actions = await actionsOn(cliProject(CONFIG, onTestFinished), { createRunHost, now: () => 0 })

    await actions.driven([invoices])
    await actions.stop({ feature: invoices })
    await actions.driven([invoices])

    expect(asked).toEqual([invoices, invoices])
  })

  it('counts a feature whose run host cannot be reached as driven by no process', async ({ onTestFinished }) => {
    const { createRunHost } = runHost({
      driver: async () => {
        throw new Error('coder ssh: connection refused')
      },
    })
    const actions = await actionsOn(cliProject(CONFIG, onTestFinished), { createRunHost })

    expect(await actions.driven([invoices])).toEqual([])
  })

  it('counts a feature as driven by no process when the runner has no run host to follow', async ({
    onTestFinished,
  }) => {
    const actions = await actionsOn(cliProject(CONFIG, onTestFinished), {
      createRunHost: async () => {
        throw new RecordError('feature invoices has no running workspace invoices-plan')
      },
    })

    expect(await actions.driven([invoices])).toEqual([])
  })

  it('reads the lock of this checkout at each ask, with an inbox, without asking the run host of a feature it holds', async ({
    onTestFinished,
  }) => {
    const project = cliProject(CONFIG, onTestFinished)
    const lock = join(project.cwd, 'tmp/factory/locks/invoices.lock')
    mkdirSync(join(project.cwd, 'tmp/factory/locks'), { recursive: true })
    const since = new Date().toISOString()
    writeFileSync(lock, JSON.stringify({ pid: process.pid, since }))
    const { createRunHost, asked } = runHost({})
    const actions = await actionsOn(project, { createRunHost, now: () => 0 })

    expect(await actions.driven([invoices])).toEqual([
      { feature: invoices, driver: { pid: process.pid, since }, inbox: true },
    ])
    expect(asked).toEqual([])
    rmSync(lock)
    expect(await actions.driven([invoices])).toEqual([])
  })
})
