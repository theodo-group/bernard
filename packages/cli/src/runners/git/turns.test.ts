import { id } from '@bernard/testing/ids'
import { describe, expect, it } from 'vitest'
import { tmux } from '#cli/adapters/tmux/supervisor.ts'
import type { Exec } from '#cli/processes/process.ts'
import { none } from '#cli/runners/none.ts'
import type { WorkEvent } from '#cli/runners/runner.ts'
import { fakeSlots } from '#cli-test/helpers/fakes/workspace-slots.ts'
import type { Place } from './git.ts'
import { gitTurns, NoBranchError } from './turns.ts'

const ok: Exec = { code: 0, stdout: '', stderr: '', timedOut: false }

function turnsOn(shell: (script: string) => Promise<Exec>) {
  const events: WorkEvent[] = []
  const place: Place = {
    name: ({ ticket }) => (ticket === undefined ? 'invoices' : `invoices-${ticket}`),
    prepare: async () => {},
    shell: (_owner, { script }) => shell(script),
    supervisor: async () => none,
    supervisors: { none, tmux },
    slots: fakeSlots(),
    ticketBranches: 'local',
    runner: 'local',
    release: async () => {},
    park: async () => {},
    releaseFeature: async () => {},
    parkFeature: async () => {},
    discard: async () => {},
  }
  const turns = gitTurns(place, { timeout: 60_000, emit: (event) => events.push(event) })
  return { turns, events }
}

const ticket = { feature: id.FEATURE, ticket: id.FIRST_TICKET }

describe('the orchestrator’s work in a working copy’s turn', () => {
  it('traces each piece of work as queued, started and ended under one id, with its working copy, ticket and kind', async () => {
    const { turns, events } = turnsOn(async () => ok)

    await turns.git(ticket, { kind: 'record', script: 'git commit' })

    expect(events).toEqual([
      { type: 'work.queued', workId: 'invoices-01/1-record', where: 'invoices-01', ticket: '01', kind: 'record' },
      { type: 'work.start', workId: 'invoices-01/1-record', where: 'invoices-01', ticket: '01', kind: 'record' },
      { type: 'work.end', workId: 'invoices-01/1-record', where: 'invoices-01', ticket: '01', kind: 'record' },
    ])
  })

  it('queues a piece of work at once, but starts it only once the work ahead in the working copy’s turn ended', async () => {
    const finish = Promise.withResolvers<Exec>()
    const running = Promise.withResolvers<void>()
    const { turns, events } = turnsOn(() => {
      running.resolve()
      return finish.promise
    })

    const first = turns.git(ticket, { kind: 'record', script: 'git commit' })
    const second = turns.inTurn({ owner: ticket, kind: 'push' }, async () => {})
    await running.promise

    expect(events.map(({ type, kind }) => `${type} ${kind}`)).toEqual([
      'work.queued record',
      'work.queued push',
      'work.start record',
    ])
    finish.resolve(ok)
    await Promise.all([first, second])
    expect(events.map(({ type, kind }) => `${type} ${kind}`).slice(3)).toEqual([
      'work.end record',
      'work.start push',
      'work.end push',
    ])
  })

  it('starts the work of another working copy without waiting', async () => {
    const { turns, events } = turnsOn(() => new Promise<Exec>(() => {}))

    void turns.git(ticket, { kind: 'record', script: 'git commit' })
    await turns.inTurn({ owner: { feature: id.FEATURE }, kind: 'land' }, async () => {})

    expect(events.filter(({ type }) => type === 'work.end')).toEqual([
      { type: 'work.end', workId: 'invoices/2-land', where: 'invoices', kind: 'land' },
    ])
  })

  it('ends a piece of work whose script fails with its error', async () => {
    const { turns, events } = turnsOn(async () => ({ ...ok, code: 1, stderr: 'rejected' }))

    await expect(turns.git(ticket, { kind: 'push', script: 'git push' })).rejects.toThrow('rejected')

    expect(events.at(-1)).toEqual({
      type: 'work.end',
      workId: 'invoices-01/1-push',
      where: 'invoices-01',
      ticket: '01',
      kind: 'push',
      error: 'git in invoices-01 failed: rejected',
    })
  })

  it('ends a piece of work whose script ran past its time limit as timed out', async () => {
    const { turns, events } = turnsOn(async () => ({ ...ok, timedOut: true }))

    await expect(turns.git(ticket, { kind: 'scope-check', script: 'git diff' })).rejects.toThrow('timed out')

    expect(events.at(-1)).toMatchObject({ type: 'work.end', kind: 'scope-check', timedOut: true })
  })

  it('never traces the script the work runs', async () => {
    const { turns, events } = turnsOn(async () => ok)

    await turns.git(ticket, { kind: 'record', script: 'git commit -m secret-script' })

    expect(JSON.stringify(events)).not.toContain('secret-script')
  })

  it('ends ok the work that finds no branch, which a read takes for a missing record', async () => {
    const { turns, events } = turnsOn(async () => ok)

    await expect(
      turns.inTurn({ owner: { feature: id.FEATURE }, kind: 'other' }, async () => {
        throw new NoBranchError('no branch')
      }),
    ).rejects.toThrow(NoBranchError)

    expect(events.at(-1)).toEqual({ type: 'work.end', workId: 'invoices/1-other', where: 'invoices', kind: 'other' })
  })
})
