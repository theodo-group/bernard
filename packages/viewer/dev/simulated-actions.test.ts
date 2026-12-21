import { FeatureName } from '@bernard/contracts/ids'
import { describe, expect, it } from 'vitest'
import { endingOf, type LaunchEnding } from './launch-endings.ts'
import { simulatedActions } from './simulated-actions.ts'

const feature = FeatureName.parse('invoices')
const request = { launch: 'one', feature, fresh: false }
const run = { id: '20261104-091500', feature, startedAt: '2026-11-04T09:15:00.000Z', pid: 1 }

function simulated(ending: LaunchEnding) {
  let time = Date.parse('2026-11-04T10:00:00.000Z')
  const pass = async (ms: number) => {
    time += ms
  }
  return { actions: simulatedActions({ ending: () => ending, now: () => time, wait: pass }), pass }
}

describe('simulatedActions', () => {
  it('takes a launch through its states to the latest run of its feature', async () => {
    const { actions, pass } = simulated('started')
    const launching = actions.run(request)
    expect(actions.launches([run])[0]?.state).toBe('checking')
    expect(await launching).toEqual({ started: feature })
    expect(actions.launches([run])[0]?.state).toBe('spawning')
    await pass(5_000)
    expect(actions.launches([run])[0]?.state).toBe('booting')
    await pass(10_000)
    expect(actions.launches([run])[0]).toMatchObject({ state: 'started', run: run.id })
    await pass(61_000)
    expect(actions.launches([run])).toEqual([])
  })

  it('keeps a failed launch until it is dismissed', async () => {
    const { actions, pass } = simulated('failed')
    await actions.run(request)
    await pass(600_000)
    expect(actions.launches([])[0]).toMatchObject({ state: 'failed', code: 1 })
    actions.dismiss('one')
    expect(actions.launches([])).toEqual([])
  })

  it('refuses a run whose feature has a record, and takes its resume or a fresh start', async () => {
    const { actions } = simulated('recorded')
    expect(await actions.run(request)).toMatchObject({ why: 'recorded' })
    expect(actions.launches([])).toEqual([])
    expect(await actions.run({ ...request, fresh: true })).toEqual({ started: feature })
    expect(await actions.resume({ launch: 'two', feature })).toEqual({ started: feature })
  })
})

describe('endingOf', () => {
  it('reads the ending among the cookies, and starts the run when none or an unknown one is set', () => {
    expect(endingOf('theme=dark; launch-ending=failed')).toBe('failed')
    expect(endingOf('launch-ending=lost')).toBe('started')
    expect(endingOf(undefined)).toBe('started')
  })
})
