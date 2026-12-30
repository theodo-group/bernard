import { mkdirSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { join } from 'node:path'
import { FeatureName } from '@bernard/contracts/ids'
import { jsonlTelemetry } from '@bernard/telemetry/jsonl'
import { aRunIdentity } from '@bernard/testing/run-identity'
import { tempFolder } from '@bernard/testing/temp-folder'
import { untilInMemory, waiting } from '@bernard/testing/waits'
import { createApi } from '@bernard/viewer/server/api'
import { describe, expect, it, onTestFinished, vi } from 'vitest'
import { loadConfig } from '#cli/config.ts'
import { followMirror, type MirrorRuns } from '#cli/runners/run-mirror.ts'
import { runsDir } from '#cli/telemetry.ts'

async function project() {
  const root = tempFolder('factory-view-')
  mkdirSync(join(root, '.factory'))
  writeFileSync(
    join(root, '.factory/factory.config.ts'),
    `export default { harness: 'claude-code', project: { name: 'Acme' }, adapters: { forge: { type: 'github' }, runner: { type: 'coder', template: 'acme', repo: 'https://example.com/acme.git' } } }\n`,
  )
  const config = await loadConfig(join(root, '.factory'))
  return { root, config, runs: runsDir(config, root) }
}

async function listedFeatures(runs: string): Promise<string[]> {
  const api = createApi(jsonlTelemetry(runs))
  const server = createServer((request, response) => api(request, response, () => response.end()))
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  onTestFinished(() => {
    server.close()
  })
  const address = server.address()
  const port = typeof address === 'object' && address !== null ? address.port : 0
  const listed: { feature: string }[] = await (await fetch(`http://127.0.0.1:${port}/api/runs`)).json()
  return listed.map(({ feature }) => feature).sort()
}

describe('bernard view on a runner that keeps its runs in the feature workspaces', () => {
  it('lists the run of a feature workspace beside a local run', async () => {
    const { root, config, runs } = await project()
    const local = jsonlTelemetry(runs).start(aRunIdentity({ feature: FeatureName.parse('invoices') }))
    local.append({ kind: 'trace' }, JSON.stringify({ type: 'run.start', at: '2026-11-01T10:00:00.000Z' }))
    const copied = Promise.withResolvers<void>()
    const remote: MirrorRuns = async (_config, { into }) => {
      const run = jsonlTelemetry(into).start(aRunIdentity({ feature: FeatureName.parse('refunds'), pid: 2 }))
      run.append({ kind: 'trace' }, JSON.stringify({ type: 'run.start', at: '2026-11-01T10:00:01.000Z' }))
      copied.resolve()
      return new Map([['refunds-plan', undefined]])
    }

    const stop = followMirror({ mirror: remote }, { config, root, env: {}, into: runs, warn: () => {}, say: () => {} })
    onTestFinished(stop)

    await waiting(
      () => 'the first copy',
      () => copied.promise,
    )
    expect(await listedFeatures(runs)).toEqual(['invoices', 'refunds'])
  })

  it('starts following before the first copy ends, so the viewer serves at once', async () => {
    const { root, config, runs } = await project()
    let passes = 0
    const hanging: MirrorRuns = () => {
      passes += 1
      return new Promise(() => {})
    }

    const stop = followMirror({ mirror: hanging }, { config, root, env: {}, into: runs, warn: () => {}, say: () => {} })
    onTestFinished(stop)

    expect(passes).toBe(1)
  })

  describe('warnings', () => {
    const followingProject = async () => {
      vi.useFakeTimers()
      onTestFinished(() => {
        vi.useRealTimers()
      })
      const { root, config, runs } = await project()
      const warn = vi.fn()
      const say = vi.fn()
      const follow = (mirror: MirrorRuns) => {
        const stop = followMirror({ mirror }, { config, root, env: {}, into: runs, warn, say })
        onTestFinished(stop)
        return stop
      }
      return { warn, say, follow }
    }
    const scripted = (passes: Record<string, string | undefined>[]): MirrorRuns => {
      let pass = 0
      return async () => new Map(Object.entries(passes[Math.min(pass++, passes.length - 1)] ?? {}))
    }

    it('warns once of a workspace whose copy fails the same way, whatever the other workspace does', async () => {
      const { warn, follow } = await followingProject()
      follow(
        scripted([
          { 'a-plan': 'a failed', 'b-plan': undefined },
          { 'a-plan': 'a failed', 'b-plan': 'b failed' },
          { 'a-plan': 'a failed', 'b-plan': undefined },
          { 'a-plan': 'a failed', 'b-plan': 'b failed' },
        ]),
      )
      await vi.advanceTimersByTimeAsync(6000)

      expect(warn.mock.calls.filter(([message]) => message === 'a failed')).toEqual([['a failed']])
    })

    it('warns again of a workspace that fails again after it was copied again', async () => {
      const { warn, say, follow } = await followingProject()
      follow(
        scripted([
          { 'b-plan': undefined },
          { 'b-plan': 'b failed' },
          { 'b-plan': undefined },
          { 'b-plan': 'b failed' },
        ]),
      )
      await vi.advanceTimersByTimeAsync(6000)

      expect(warn.mock.calls).toEqual([['b failed'], ['b failed']])
      expect(say.mock.calls).toEqual([["workspace b-plan's runs are copied again"]])
    })

    it('warns again when the failure of a workspace changes, and says once that it is copied again', async () => {
      const { warn, say, follow } = await followingProject()
      follow(
        scripted([
          { 'a-plan': 'first failure' },
          { 'a-plan': 'second failure' },
          { 'a-plan': undefined },
          { 'a-plan': undefined },
        ]),
      )
      await vi.advanceTimersByTimeAsync(6000)

      expect(warn.mock.calls).toEqual([['first failure'], ['second failure']])
      expect(say.mock.calls).toEqual([["workspace a-plan's runs are copied again"]])
    })

    it('forgets without a word a workspace that is gone, and warns again when it comes back failing', async () => {
      const { warn, say, follow } = await followingProject()
      follow(scripted([{ 'a-plan': 'a failed' }, {}, { 'a-plan': 'a failed' }]))
      await vi.advanceTimersByTimeAsync(4000)

      expect(warn.mock.calls).toEqual([['a failed'], ['a failed']])
      expect(say).not.toHaveBeenCalled()
    })

    it('warns once of a pass that throws, says when a pass succeeds again, and keeps the states of the workspaces', async () => {
      const { warn, say, follow } = await followingProject()
      let pass = 0
      follow(async () => {
        pass += 1
        if (pass === 1) {
          return new Map([['a-plan', 'a failed']])
        }
        if (pass <= 3) {
          throw new Error('coder list failed')
        }
        return new Map([['a-plan', 'a failed']])
      })
      await vi.advanceTimersByTimeAsync(8000)

      expect(warn.mock.calls).toEqual([
        ['a failed'],
        ['the runs of the feature working copies are not copied: coder list failed'],
      ])
      expect(say.mock.calls).toEqual([['the runs of the feature working copies are copied again']])
    })
  })

  it('starts the next pass 2 s after the previous one ended, never before', async () => {
    vi.useFakeTimers()
    onTestFinished(() => {
      vi.useRealTimers()
    })
    const { root, config, runs } = await project()
    const mirror = vi.fn<MirrorRuns>(async () => {
      // biome-ignore lint/plugin/sleep: the clock is a fake one, which the test moves
      await new Promise((resolve) => setTimeout(resolve, 10_000))
      return new Map()
    })

    const stop = followMirror({ mirror }, { config, root, env: {}, into: runs, warn: () => {}, say: () => {} })
    onTestFinished(stop)
    await vi.advanceTimersByTimeAsync(11_000)
    expect(mirror).toHaveBeenCalledTimes(1)
    await vi.advanceTimersByTimeAsync(1000)
    expect(mirror).toHaveBeenCalledTimes(2)
  })

  it('aborts the signal the mirror received when the viewer stops', async () => {
    const { root, config, runs } = await project()
    let received: AbortSignal | undefined
    const mirror: MirrorRuns = (_config, { signal }) => {
      received = signal
      return new Promise(() => {})
    }

    const stop = followMirror({ mirror }, { config, root, env: {}, into: runs, warn: () => {}, say: () => {} })
    expect(received?.aborted).toBe(false)
    stop()

    expect(received?.aborted).toBe(true)
  })

  it('prepares the runner before its first copy, as a local Coder is started', async () => {
    const { root, config, runs } = await project()
    const order: string[] = []
    const say = vi.fn()
    const mirror: MirrorRuns = async () => {
      order.push('copied')
      return new Map()
    }

    const stop = followMirror(
      {
        mirror,
        prepare: async ({ say }) => {
          say('starting the local Coder')
          order.push('prepared')
        },
      },
      { config, root, env: {}, into: runs, say, warn: () => {} },
    )
    onTestFinished(stop)

    await untilInMemory(() => order.length === 2)
    expect(order).toEqual(['prepared', 'copied'])
    expect(say).toHaveBeenCalledWith('starting the local Coder')
  })

  it('warns of a runner it cannot prepare, and copies all the same', async () => {
    const { root, config, runs } = await project()
    const warn = vi.fn()
    let passes = 0
    const mirror: MirrorRuns = async () => {
      passes += 1
      return new Map()
    }

    const stop = followMirror(
      {
        mirror,
        prepare: async () => {
          throw new Error('the local Coder did not answer at http://localhost:7080')
        },
      },
      { config, root, env: {}, into: runs, say: () => {}, warn },
    )
    onTestFinished(stop)

    await untilInMemory(() => passes === 1)
    expect(warn).toHaveBeenCalledWith('the local Coder did not answer at http://localhost:7080')
  })
})
