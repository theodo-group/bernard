import { describe, expect, it } from 'vitest'
import type { OpenIssues } from '#viewer/shared/actions.ts'
import { api, recorded, server, setUpViewer } from '#viewer/test/helpers.ts'

setUpViewer()

const LISTED: OpenIssues = {
  issues: [
    { key: 'DATA-20', title: 'Export the invoices', status: 'To Do' },
    { key: 'DATA-21', title: 'Pay the staff' },
  ],
  partial: true,
}

describe('GET /api/tracker-issues', () => {
  it('answers the open issues of the tracker the actions list', async () => {
    const { actions } = recorded()

    const response = await fetch(`${await api({ ...actions, trackerIssues: async () => LISTED })}/api/tracker-issues`)

    expect([response.status, await response.json()]).toEqual([200, LISTED])
  })

  it('answers 404 when the project has no tracker, or the viewer drives no run', async () => {
    const without = await fetch(`${await api(recorded().actions)}/api/tracker-issues`)
    server?.close()
    const undriven = await fetch(`${await api()}/api/tracker-issues`)

    expect([without.status, await without.json()]).toEqual([404, { error: 'no tracker' }])
    expect([undriven.status, await undriven.json()]).toEqual([404, { error: 'no tracker' }])
  })

  it('answers 502 with a fixed body that quotes nothing of the tracker’s error', async () => {
    const { actions } = recorded()
    const trackerIssues = () => Promise.reject(new Error('JIRA_TOKEN=s3cr3t was refused by acme.atlassian.net'))

    const response = await fetch(`${await api({ ...actions, trackerIssues })}/api/tracker-issues`)
    const body = await response.text()

    expect([response.status, JSON.parse(body)]).toEqual([502, { error: 'tracker unavailable' }])
    expect(body).not.toContain('s3cr3t')
    expect(body).not.toContain('atlassian')
  })
})

describe('GET /api/actions', () => {
  it('tells the page the project has a tracker when the actions list its issues', async () => {
    const { actions } = recorded()

    const response = await fetch(`${await api({ ...actions, trackerIssues: async () => LISTED })}/api/actions`)

    expect(await response.json()).toEqual({
      names: ['feature', 'bugfix'],
      defaultPipeline: 'feature',
      generated: [],
      tracker: true,
    })
  })
})
