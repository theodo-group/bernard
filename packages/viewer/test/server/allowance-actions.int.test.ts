import { describe, expect, it } from 'vitest'
import { api, post, recorded, setUpViewer, stalled } from '#viewer/test/helpers.ts'

setUpViewer()

describe('the viewer’s actions', () => {
  it('launches the resume with the restored paths it allows, as literal globs', async () => {
    stalled()
    const { actions, resumes } = recorded()
    const paths = ['.github/ci.yml', 'docs/**', 'src/routes/[id].tsx']

    const response = await post(await api(actions), {
      path: '/api/resume',
      body: {
        feature: 'invoices',
        ticket: '03',
        event: { type: 'allow', paths },
      },
    })

    expect(response.status).toBe(202)
    expect(resumes).toEqual([
      {
        feature: 'invoices',
        ticket: '03',
        event: { type: 'allow', paths: ['.github/ci.yml', 'docs/[*][*]', 'src/routes/[[]id].tsx'] },
      },
    ])
  })

  it('refuses an allowance of no path', async () => {
    stalled()
    const { actions, resumes } = recorded()

    const response = await post(await api(actions), {
      path: '/api/resume',
      body: {
        feature: 'invoices',
        ticket: '03',
        event: { type: 'allow', paths: [] },
      },
    })

    expect([response.status, await response.json()]).toEqual([400, { error: expect.stringContaining('paths') }])
    expect(resumes).toEqual([])
  })

  it('resumes the feature with the retry it waits for', async () => {
    stalled()
    const { actions, resumes } = recorded()

    const response = await post(await api(actions), {
      path: '/api/resume',
      body: { feature: 'invoices', event: { type: 'retry' } },
    })

    expect(response.status).toBe(202)
    expect(resumes).toEqual([{ feature: 'invoices', event: { type: 'retry' } }])
  })

  it('resumes a ticket retried from a step', async () => {
    stalled()
    const { actions, resumes } = recorded()

    const response = await post(await api(actions), {
      path: '/api/resume',
      body: { feature: 'invoices', ticket: '03', event: { type: 'retry', from: 'apply-review' } },
    })

    expect(response.status).toBe(202)
    expect(resumes).toEqual([{ feature: 'invoices', ticket: '03', event: { type: 'retry', from: 'apply-review' } }])
  })

  it('refuses a retry that carries an unknown key', async () => {
    stalled()
    const { actions, resumes } = recorded()

    const response = await post(await api(actions), {
      path: '/api/resume',
      body: { feature: 'invoices', ticket: '03', event: { type: 'retry', step: 'apply-review' } },
    })

    expect(response.status).toBe(400)
    expect(resumes).toEqual([])
  })

  it('refuses a retry from something that is no step', async () => {
    stalled()
    const { actions, resumes } = recorded()

    const response = await post(await api(actions), {
      path: '/api/resume',
      body: { feature: 'invoices', ticket: '03', event: { type: 'retry', from: 'Apply Review' } },
    })

    expect([response.status, await response.json()]).toEqual([400, { error: expect.stringContaining('from') }])
    expect(resumes).toEqual([])
  })

  it('shows the lock’s refusal of a feature another process drives', async () => {
    const held = 'feature invoices is driven by process 4242 since 2026-10-28T09:00:00.000Z'
    const response = await post(await api(recorded({ refused: held, why: 'driven' }).actions), {
      path: '/api/run',
      body: {
        feature: 'invoices',
        fresh: false,
      },
    })

    expect([response.status, await response.json()]).toEqual([409, { error: held, why: 'driven' }])
  })

  it('shows the refusal of a step a supervisor this machine lacks ran, with the install that brings it back', async () => {
    const stranded = 'ticket 01: build #1 ran in tmux, which this machine lacks now'
    const response = await post(
      await api(recorded({ refused: stranded, why: 'stranded', install: 'brew install tmux' }).actions),
      { path: '/api/resume', body: { feature: 'invoices' } },
    )

    expect([response.status, await response.json()]).toEqual([
      409,
      { error: stranded, why: 'stranded', install: 'brew install tmux' },
    ])
  })

  it('resumes the feature restarting its stranded step attached, when asked to', async () => {
    const { actions, resumes } = recorded()

    const response = await post(await api(actions), {
      path: '/api/resume',
      body: { feature: 'invoices', restartAttached: true },
    })

    expect(response.status).toBe(202)
    expect(resumes).toEqual([{ feature: 'invoices', restartAttached: true }])
  })
})
