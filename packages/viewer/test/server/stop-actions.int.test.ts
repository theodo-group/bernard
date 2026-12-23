import { FeatureName } from '@bernard/contracts/ids'
import type { DrivenFeature } from '@bernard/telemetry/runs/summary'
import { describe, expect, it } from 'vitest'
import type { Actions } from '#viewer/shared/actions.ts'
import { api, DRIVEN, post, recorded, setUpViewer, writtenRun } from '#viewer/test/helpers.ts'

setUpViewer()

const stopping = (body: string | object, headers?: Record<string, string>) => ({
  path: '/api/stop',
  body: typeof body === 'string' ? body : JSON.stringify(body),
  ...(headers && { headers }),
})

describe('POST /api/stop', () => {
  it('stops the feature, answering 202', async () => {
    const { actions, stops } = recorded()

    const response = await post(await api(actions), stopping({ feature: 'invoices' }))

    expect([response.status, await response.json()]).toEqual([202, { stopped: 'invoices', pid: DRIVEN.driver.pid }])
    expect(stops).toEqual([{ feature: FeatureName.parse('invoices') }])
  })

  it.each([
    { name: 'a request from another origin', headers: { origin: 'http://attacker.example' }, status: 403 },
    { name: 'a body that is not JSON', headers: { 'content-type': 'text/plain' }, status: 415 },
  ])('refuses $name, and stops nothing', async ({ headers, status }) => {
    const { actions, stops } = recorded()

    const response = await post(await api(actions), stopping({ feature: 'invoices' }, headers))

    expect(response.status).toBe(status)
    expect(stops).toEqual([])
  })

  it.each([
    { name: 'a body that is broken JSON', body: '{"feature":' },
    { name: 'a body with no feature', body: '{}' },
    { name: 'a body that names a pid', body: '{"feature":"invoices","pid":1}' },
    { name: 'a feature that leads out of the locks folder', body: '{"feature":"../../../home/me/x"}' },
  ])('refuses $name with 400, and stops nothing', async ({ body }) => {
    const { actions, stops } = recorded()

    const response = await post(await api(actions), stopping(body))

    expect(response.status).toBe(400)
    expect(stops).toEqual([])
  })

  it('answers 409 when no process drives the feature', async () => {
    const { actions } = recorded()
    const idle: Actions = { ...actions, stop: async () => ({ refused: 'no process drives it', why: 'idle' }) }

    const response = await post(await api(idle), stopping({ feature: 'invoices' }))

    expect([response.status, await response.json()]).toEqual([409, { error: 'no process drives it', why: 'idle' }])
  })

  it('lists the run it stopped as interrupted once its process no longer drives the feature, and no other', async () => {
    const minuteAgo = new Date(Date.now() - 60_000)
    const pipeline = { at: '2026-10-28T09:00:00.000Z', type: 'run.pipeline', pipelineName: 'default', pipeline: {} }
    writtenRun('20261028-090000', {
      events: [pipeline],
      updatedAt: minuteAgo,
      identity: { feature: FeatureName.parse('invoices'), pid: DRIVEN.driver.pid },
    })
    writtenRun('20261028-090001', {
      events: [pipeline],
      updatedAt: minuteAgo,
      identity: { feature: FeatureName.parse('payroll'), pid: 4344 },
    })
    let driven: DrivenFeature[] = [DRIVEN]
    const url = await api({ ...recorded().actions, driven: async () => driven })
    const statuses = async () => {
      const runs: { feature: string; status: string }[] = await (await fetch(`${url}/api/runs`)).json()
      return runs.map(({ feature, status }) => `${feature} ${status}`)
    }

    expect((await post(url, stopping({ feature: 'invoices' }))).status).toBe(202)
    expect(await statuses()).toEqual(['payroll running', 'invoices running'])
    driven = []
    expect(await statuses()).toEqual(['payroll running', 'invoices interrupted'])
  })
})

describe('asking which features a process drives', () => {
  const minuteAgo = new Date(Date.now() - 60_000)
  const pipeline = { at: '2026-10-28T09:00:00.000Z', type: 'run.pipeline', pipelineName: 'default', pipeline: {} }
  const end = { at: '2026-10-28T09:05:00.000Z', type: 'run.end', status: 'done', waiting: [], done: [] }

  const asking = () => {
    const asked: string[][] = []
    const actions: Actions = {
      ...recorded().actions,
      driven: async (open) => {
        asked.push(open)
        return [DRIVEN]
      },
    }
    return { actions, asked }
  }

  it('asks once per listing of the runs, only for the features of the runs that never wrote their end', async () => {
    writtenRun('20261028-090000', {
      events: [pipeline],
      updatedAt: minuteAgo,
      identity: { feature: FeatureName.parse('invoices'), pid: DRIVEN.driver.pid },
    })
    writtenRun('20261028-090001', {
      events: [pipeline, end],
      updatedAt: minuteAgo,
      identity: { feature: FeatureName.parse('payroll'), pid: 4344 },
    })
    const { actions, asked } = asking()

    await fetch(`${await api(actions)}/api/runs`)

    expect(asked).toEqual([['invoices']])
  })

  it('asks nothing when every run wrote its end', async () => {
    writtenRun('20261028-090001', {
      events: [pipeline, end],
      updatedAt: minuteAgo,
      identity: { feature: FeatureName.parse('payroll'), pid: 4344 },
    })
    const { actions, asked } = asking()

    const runs: { status: string }[] = await (await fetch(`${await api(actions)}/api/runs`)).json()

    expect(runs.map(({ status }) => status)).toEqual(['done'])
    expect(asked).toEqual([])
  })

  it('answers GET /api/driven with the drivers of the features of the runs that never wrote their end', async () => {
    writtenRun('20261028-090000', {
      events: [pipeline],
      updatedAt: minuteAgo,
      identity: { feature: FeatureName.parse('invoices'), pid: DRIVEN.driver.pid },
    })
    writtenRun('20261028-090001', {
      events: [pipeline, end],
      updatedAt: minuteAgo,
      identity: { feature: FeatureName.parse('payroll'), pid: 4344 },
    })
    const { actions, asked } = asking()

    const response = await fetch(`${await api(actions)}/api/driven`)

    expect(await response.json()).toEqual([DRIVEN])
    expect(asked).toEqual([['invoices']])
  })
})
