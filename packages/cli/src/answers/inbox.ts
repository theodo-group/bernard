import { randomBytes } from 'node:crypto'
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { ActorRef } from '@bernard/contracts/actor-ref'
import type { FeatureName, TicketId } from '@bernard/contracts/ids'
import { parseJson } from '@bernard/contracts/json'
import { type InboxAnswer, InboxAnswerSchema, type InboxEvent, InboxEventSchema } from '@bernard/contracts/record/inbox'
import { messageOf } from '#cli/errors.ts'
import { type Holder, holderOf } from '#cli/processes/lock.ts'
import { featureLock, type Project } from '#cli/project.ts'
import type { CreateRecordReads } from '#cli/records/port.ts'
import { recordedStatus } from '#cli/status.ts'
import type { CommandLineEvent } from './command-line-event.ts'
import { refusal } from './refusal.ts'
import { stepWaitingOn } from './waits.ts'

export interface Inbox {
  folder: string
  taking: Set<string>
}

export type InboxFile = { id: string; path: string } & ({ answer: InboxAnswer } | { error: string })

export type DrivenAnswer = { written: string; driver: Holder } | { refused: string }

export function inboxOf({ root, config }: Pick<Project, 'root' | 'config'>, feature: FeatureName): string {
  return join(root, config.paths.scratch, 'inbox', feature)
}

export function writeAnswer(folder: string, answer: InboxAnswer): string {
  mkdirSync(folder, { recursive: true })
  const id = `${Date.now()}-${randomBytes(4).toString('hex')}`
  const written = join(folder, `${id}.json`)
  const partial = join(folder, `${id}.tmp`)
  writeFileSync(partial, `${JSON.stringify(answer)}\n`)
  renameSync(partial, written)
  return written
}

export function readAnswers(folder: string): InboxFile[] {
  const names = existsSync(folder) ? readdirSync(folder).filter((name) => name.endsWith('.json')) : []
  return names.sort().map((name) => {
    const path = join(folder, name)
    const id = name.slice(0, -'.json'.length)
    try {
      return { id, path, answer: parseJson(InboxAnswerSchema, { text: readFileSync(path, 'utf8'), file: path }) }
    } catch (error) {
      return { id, path, error: messageOf(error) }
    }
  })
}

export function removeAnswer(path: string): void {
  rmSync(path, { force: true })
}

const CLOSED = 'closed'

export function openInbox(folder: string): void {
  rmSync(join(folder, CLOSED), { force: true })
}

export function isClosed(folder: string): boolean {
  return existsSync(join(folder, CLOSED))
}

export function dropLeftovers(inbox: Inbox, say: (line: string) => void): void {
  mkdirSync(inbox.folder, { recursive: true })
  writeFileSync(join(inbox.folder, CLOSED), '')
  for (const { id, path } of readAnswers(inbox.folder)) {
    if (!inbox.taking.has(path)) {
      removeAnswer(path)
      say(`answer ${id} dropped: the run ended before it took it, \`bernard resume\` sends it again`)
    }
  }
}

function isInboxEvent(sent: CommandLineEvent): sent is { ticket?: TicketId; event: InboxEvent } {
  return InboxEventSchema.safeParse(sent.event).success
}

// Warning: the driver closes its inbox before it drops what is left, and releases its lock much later. An answer
// written in between is taken by no one: it is kept only if the inbox is still open and the same process still drives.
export function confirmWritten({
  folder,
  written,
  driver,
  lock,
}: {
  folder: string
  written: string
  driver: Holder
  lock: string
}): boolean {
  const current = holderOf(lock)
  if (!isClosed(folder) && current?.pid === driver.pid && current.since === driver.since) {
    return true
  }
  removeAnswer(written)
  return false
}

export async function answerDriven(
  project: Pick<Project, 'root' | 'config'>,
  options: {
    feature: FeatureName
    sent: CommandLineEvent
    flags: string[]
    createRecordReads: CreateRecordReads
    env: Record<string, string | undefined>
  },
): Promise<DrivenAnswer | undefined> {
  const { feature, sent } = options
  const lock = featureLock(project, feature)
  const driver = holderOf(lock)
  if (driver === undefined || !isInboxEvent(sent)) {
    return undefined
  }
  const status = await recordedStatus({
    cwd: project.root,
    feature,
    createRecordReads: options.createRecordReads,
    env: options.env,
  })
  if (status === undefined) {
    return { refused: `feature ${feature} has no record yet: nothing waits on an answer` }
  }
  const refused = refusal(status.view, { sent, flags: options.flags, driven: true })
  const step = stepWaitingOn(status.view, sent)
  if (refused !== undefined || step === undefined) {
    return {
      refused: refused ?? `${new ActorRef(feature, sent.ticket).label} waits for no ${sent.event.type}`,
    }
  }
  const answer = { feature, ...(sent.ticket !== undefined && { ticket: sent.ticket }), step, event: sent.event }
  const folder = inboxOf(project, feature)
  if (isClosed(folder)) {
    return undefined
  }
  const written = writeAnswer(folder, answer)
  return confirmWritten({ folder, written, driver, lock }) ? { written, driver } : undefined
}
