import { describe, expect, it } from 'vitest'
import {
  api,
  BOOTING,
  DRIVEN,
  IDENTITY,
  LAUNCH,
  post,
  recorded,
  server,
  setUpViewer,
  stalled,
  telemetry,
  trace,
} from '#viewer/test/helpers.ts'

setUpViewer()

describe('the viewer’s actions', () => {
  it('gives the project’s pipelines, and tells a viewer without actions that it drives no run', async () => {
    expect(await (await fetch(`${await api(recorded().actions)}/api/actions`)).json()).toEqual({
      names: ['feature', 'bugfix'],
      defaultPipeline: 'feature',
      generated: [],
      tracker: false,
    })
    server?.close()
    const without = await fetch(`${await api()}/api/actions`)
    expect([without.status, await without.json()]).toEqual([
      404,
      { error: 'this viewer drives no run: `bernard view` does' },
    ])
  })

  it('starts a run with the launch id, the feature, the pipeline and --fresh it is given', async () => {
    const { actions, runs, launched } = recorded()
    const response = await post(await api(actions), {
      path: '/api/run',
      body: { feature: 'DATA-12', pipeline: 'bugfix', fresh: true },
    })

    expect([response.status, await response.json()]).toEqual([202, { started: 'DATA-12' }])
    expect(runs).toEqual([{ feature: 'DATA-12', pipeline: 'bugfix', fresh: true }])
    expect(launched).toEqual([LAUNCH])
  })

  it('hands the actions a run request with no feature, and answers what they started', async () => {
    const { actions, runs } = recorded()
    const response = await post(await api(actions), {
      path: '/api/run',
      body: { pipeline: 'bugfix', fresh: false },
    })

    expect([response.status, await response.json()]).toEqual([202, { started: 'bugfix-2026-10-28' }])
    expect(runs).toEqual([{ pipeline: 'bugfix', fresh: false }])
  })

  it('refuses a run or a resume whose launch id could not name a URL segment', async () => {
    const { actions, runs, resumes } = recorded()
    const url = await api(actions)

    const run = await post(url, { path: '/api/run', body: { launch: '../runs', feature: 'invoices', fresh: false } })
    const resume = await post(url, { path: '/api/resume', body: { launch: '', feature: 'invoices' } })

    expect([run.status, await run.json()]).toEqual([400, { error: expect.stringContaining('launch') }])
    expect(resume.status).toBe(400)
    expect([runs, resumes]).toEqual([[], []])
  })

  it('lists the launches, telling the actions which runs started, newest first', async () => {
    stalled()
    const { actions, listedWith } = recorded()

    const response = await fetch(`${await api(actions)}/api/launches`)

    expect([response.status, await response.json()]).toEqual([200, [BOOTING]])
    expect(listedWith).toEqual([
      [expect.objectContaining({ feature: 'invoices', pid: IDENTITY.pid, startedAt: IDENTITY.startedAt })],
    ])
  })

  it('tells the actions of a run whose driver is out of sight only once its pipeline is traced', async () => {
    const run = telemetry.start(IDENTITY)
    const { actions, listedWith } = recorded()
    const url = await api(actions)

    await fetch(`${url}/api/launches`)
    trace(run, { at: '2026-11-01T10:00:05.000Z', type: 'run.pipeline', pipelineName: 'feature', pipeline: {} })
    await fetch(`${url}/api/launches`)

    expect(listedWith).toEqual([[], [expect.objectContaining({ feature: 'invoices', pid: IDENTITY.pid })]])
  })

  it('tells the actions of a run that prepares its pipeline while a lock in sight shows its process drives it', async () => {
    telemetry.start(IDENTITY)
    const { actions, listedWith } = recorded()
    const driver = { feature: 'invoices', driver: { pid: IDENTITY.pid, since: IDENTITY.startedAt }, inbox: true }

    await fetch(`${await api({ ...actions, driven: async () => [driver] })}/api/launches`)

    expect(listedWith).toEqual([
      [expect.objectContaining({ feature: 'invoices', pid: IDENTITY.pid, status: 'preparing' })],
    ])
  })

  it('lists the features a process drives, whoever started it, and none to a viewer without actions', async () => {
    const response = await fetch(`${await api(recorded().actions)}/api/driven`)
    expect([response.status, await response.json()]).toEqual([200, [DRIVEN]])
    server?.close()
    expect((await fetch(`${await api()}/api/driven`)).status).toBe(404)
  })

  it('dismisses a launch from the viewer’s own page only, and refuses an id that names no launch', async () => {
    const { actions, dismissed } = recorded()
    const url = await api(actions)

    expect((await post(url, { path: `/api/launches/${LAUNCH}/dismiss`, body: {} })).status).toBe(200)
    const foreign = await post(url, {
      path: `/api/launches/${LAUNCH}/dismiss`,
      body: {},
      headers: { origin: 'http://attacker.example' },
    })
    const malformed = await post(url, { path: '/api/launches/a.b/dismiss', body: {} })

    expect([foreign.status, malformed.status]).toEqual([403, 400])
    expect(dismissed).toEqual([LAUNCH])
  })
})
