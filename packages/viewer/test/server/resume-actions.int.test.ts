import { FeatureName } from '@bernard/contracts/ids'
import { describe, expect, it } from 'vitest'
import { api, post, recorded, setUpViewer, stalled } from '#viewer/test/helpers.ts'

setUpViewer()

describe('the viewer’s actions', () => {
  it('resumes the feature, sending the event to the ticket that waits on it', async () => {
    stalled()
    const { actions, resumes } = recorded()
    const url = await api(actions)

    expect((await post(url, { path: '/api/resume', body: { feature: 'invoices' } })).status).toBe(202)
    expect(
      (
        await post(url, {
          path: '/api/resume',
          body: { feature: 'invoices', ticket: '01', event: { type: 'gate.approved' } },
        })
      ).status,
    ).toBe(202)
    const merged = { feature: 'invoices', ticket: '01', event: { type: 'pr.merged' } }
    expect((await post(url, { path: '/api/resume', body: merged })).status).toBe(202)
    const answers = { currency: 'EUR', rounding: 'up' }
    const answered = { feature: 'invoices', ticket: '02', event: { type: 'decisions.answered', answers } }
    expect((await post(url, { path: '/api/resume', body: answered })).status).toBe(202)
    const kept = { feature: 'invoices', ticket: '02', event: { type: 'decisions.confirmed' } }
    expect((await post(url, { path: '/api/resume', body: kept })).status).toBe(202)

    const feature = FeatureName.parse('invoices')
    expect(resumes).toEqual([
      { feature },
      { feature, ticket: '01', event: { type: 'gate.approved' } },
      { feature, ticket: '01', event: { type: 'pr.merged' } },
      { feature, ticket: '02', event: { type: 'decisions.answered', answers } },
      { feature, ticket: '02', event: { type: 'decisions.confirmed' } },
    ])
  })

  it('accepts a gate’s answer the process that drives the feature takes from its inbox, naming the feature', async () => {
    stalled()
    const { actions, resumes } = recorded({ answered: FeatureName.parse('invoices') })
    const url = await api(actions)

    const response = await post(url, {
      path: '/api/resume',
      body: { feature: 'invoices', ticket: '01', event: { type: 'gate.approved' } },
    })

    expect([response.status, await response.json()]).toEqual([202, { answered: 'invoices' }])
    expect(resumes).toEqual([
      { feature: FeatureName.parse('invoices'), ticket: '01', event: { type: 'gate.approved' } },
    ])
  })

  it.each([
    { name: 'a request from another origin', headers: { origin: 'http://attacker.example' }, status: 403 },
    { name: 'a request with no origin', headers: { origin: '' }, status: 403 },
    { name: 'a body that is not JSON', headers: { 'content-type': 'text/plain' }, status: 415 },
  ])('refuses $name, and acts on nothing', async ({ headers, status }) => {
    const { actions, runs } = recorded()
    const response = await post(await api(actions), {
      path: '/api/run',
      body: { feature: 'invoices', fresh: false },
      headers,
    })

    expect(response.status).toBe(status)
    expect(runs).toEqual([])
  })

  it('refuses a malformed body, naming the field', async () => {
    const { actions, runs } = recorded()
    const url = await api(actions)

    const broken = await post(url, { path: '/api/run', body: '{"feature":' })
    expect([broken.status, await broken.json()]).toEqual([400, { error: expect.stringContaining('is not JSON') }])
    const missing = await post(url, { path: '/api/run', body: { feature: 'invoices' } })
    expect([missing.status, await missing.json()]).toEqual([400, { error: expect.stringContaining('fresh') }])
    expect(runs).toEqual([])
  })

  it('refuses an empty feedback', async () => {
    stalled()
    const { actions, resumes } = recorded()
    const event = { type: 'gate.changesRequested', feedback: '  ' }

    const response = await post(await api(actions), {
      path: '/api/resume',
      body: { feature: 'invoices', ticket: '01', event },
    })

    expect([response.status, await response.json()]).toEqual([
      400,
      { error: expect.stringContaining('must not be blank') },
    ])
    expect(resumes).toEqual([])
  })

  it('refuses an answer to a decision with no id, though no run of the feature is left to check it against', async () => {
    const { actions, resumes } = recorded()
    const event = { type: 'decisions.answered', answers: { '': 'EUR' } }

    const response = await post(await api(actions), {
      path: '/api/resume',
      body: { feature: 'invoices', ticket: '02', event },
    })

    expect(response.status).toBe(400)
    expect(resumes).toEqual([])
  })
})
