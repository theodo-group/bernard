import { mkdirSync, mkdtempSync, readdirSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { StateName } from '@bernard/contracts/step'
import { id } from '@bernard/testing/ids'
import { describe, expect, it } from 'vitest'
import { confirmWritten, dropLeftovers, isClosed, openInbox, readAnswers, removeAnswer, writeAnswer } from './inbox.ts'

const approval = {
  feature: id.FEATURE,
  ticket: id.FIRST_TICKET,
  step: StateName.parse('human-review'),
  event: { type: 'gate.approved' as const },
}

const freshInbox = () => join(mkdtempSync(join(tmpdir(), 'inbox-')), 'inbox', id.FEATURE)

describe("a feature's inbox", () => {
  it('keeps a written answer as one JSON file, with no temporary file left', () => {
    const inbox = freshInbox()
    const written = writeAnswer(inbox, approval)
    expect(readdirSync(inbox)).toEqual([expect.stringMatching(/^\d{13}-[0-9a-f]{8}\.json$/)])
    expect(readAnswers(inbox)).toEqual([
      { id: expect.stringMatching(/^\d{13}-[0-9a-f]{8}$/), path: written, answer: approval },
    ])
  })

  it('reads its answers oldest first', () => {
    const inbox = freshInbox()
    mkdirSync(inbox, { recursive: true })
    writeFileSync(join(inbox, '1765000000200-bbbb.json'), JSON.stringify({ ...approval, ticket: id.SECOND_TICKET }))
    writeFileSync(join(inbox, '1765000000100-cccc.json'), JSON.stringify(approval))
    expect(readAnswers(inbox).map((file) => file.id)).toEqual(['1765000000100-cccc', '1765000000200-bbbb'])
  })

  it('skips an answer still being written', () => {
    const inbox = freshInbox()
    mkdirSync(inbox, { recursive: true })
    writeFileSync(join(inbox, '1765000000100-cccc.tmp'), '{"feature":')
    expect(readAnswers(inbox)).toEqual([])
  })

  it('reads a malformed answer as the error that says why', () => {
    const inbox = freshInbox()
    mkdirSync(inbox, { recursive: true })
    const path = join(inbox, '1765000000100-cccc.json')
    writeFileSync(path, JSON.stringify({ ...approval, event: { type: 'retry' } }))
    const [file] = readAnswers(inbox)
    expect(file).toEqual({ id: '1765000000100-cccc', path, error: expect.stringContaining(`${path} does not parse`) })
  })

  it('reads no answer from an inbox never written to', () => {
    expect(readAnswers(freshInbox())).toEqual([])
  })

  it('removes a taken answer', () => {
    const inbox = freshInbox()
    removeAnswer(writeAnswer(inbox, approval))
    expect(readdirSync(inbox)).toEqual([])
  })

  it('drops the answers left as the run ends, saying each, but the one being sent', () => {
    const inbox = freshInbox()
    mkdirSync(inbox, { recursive: true })
    writeFileSync(join(inbox, '1765000000100-aaaa.json'), JSON.stringify(approval))
    writeFileSync(join(inbox, '1765000000200-bbbb.json'), 'not json')
    writeFileSync(join(inbox, '1765000000300-cccc.json'), JSON.stringify(approval))
    const said: string[] = []
    dropLeftovers({ folder: inbox, taking: new Set([join(inbox, '1765000000300-cccc.json')]) }, (line) =>
      said.push(line),
    )
    expect(readdirSync(inbox).filter((name) => name.endsWith('.json'))).toEqual(['1765000000300-cccc.json'])
    expect(said).toEqual([
      'answer 1765000000100-aaaa dropped: the run ended before it took it, `bernard resume` sends it again',
      'answer 1765000000200-bbbb dropped: the run ended before it took it, `bernard resume` sends it again',
    ])
  })

  it('closes at the end of the run, even with nothing left, until the next run opens it', () => {
    const inbox = freshInbox()
    expect(isClosed(inbox)).toBe(false)
    dropLeftovers({ folder: inbox, taking: new Set() }, () => {})
    expect(isClosed(inbox)).toBe(true)
    expect(readAnswers(inbox)).toEqual([])
    openInbox(inbox)
    expect(isClosed(inbox)).toBe(false)
  })
})

describe('an answer written to the inbox of a driver', () => {
  const driver = { pid: process.pid, since: new Date().toISOString() }
  const lockHeldBy = (holder: { pid: number; since: string }) => {
    const lock = join(mkdtempSync(join(tmpdir(), 'lock-')), 'invoices.lock')
    writeFileSync(lock, JSON.stringify(holder))
    return lock
  }

  it('is kept while the inbox is open and the same process drives', () => {
    const inbox = freshInbox()
    const written = writeAnswer(inbox, approval)
    const lock = lockHeldBy(driver)
    expect(confirmWritten({ folder: inbox, written, driver, lock })).toBe(true)
    expect(readdirSync(inbox)).toHaveLength(1)
  })

  it('is removed when the driver closed its inbox between the check and the write', () => {
    const inbox = freshInbox()
    const written = writeAnswer(inbox, approval)
    dropLeftovers({ folder: inbox, taking: new Set() }, () => {})
    const lock = lockHeldBy(driver)
    expect(confirmWritten({ folder: inbox, written, driver, lock })).toBe(false)
    expect(readAnswers(inbox)).toEqual([])
  })

  it('is removed when another process holds the lock by then', () => {
    const inbox = freshInbox()
    const written = writeAnswer(inbox, approval)
    const lock = lockHeldBy({ pid: process.pid, since: new Date(Date.parse(driver.since) + 1000).toISOString() })
    expect(confirmWritten({ folder: inbox, written, driver, lock })).toBe(false)
    expect(readAnswers(inbox)).toEqual([])
  })
})
