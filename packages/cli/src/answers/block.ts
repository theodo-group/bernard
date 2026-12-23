import { ActorRef } from '@bernard/contracts/actor-ref'
import type { FeatureName, TicketId } from '@bernard/contracts/ids'
import { blockFeature } from '@bernard/orchestrator/feature/stopped-feature'
import type { AppendRecord } from '@bernard/orchestrator/ports'
import type { HumanEvent } from '@bernard/orchestrator/status/answer'
import { messageOf } from '#cli/errors.ts'
import { FeatureHeldError, type Holder, HolderUnknownError, heldBy, holderOf, whileTaken } from '#cli/processes/lock.ts'
import { featureLock, openProject, type Project } from '#cli/project.ts'
import { RecordError, readFeatureRecords } from '#cli/records/records.ts'
import { hostedRunSession } from '#cli/run/session.ts'
import { heldMessage } from '#cli/runners/held-message.ts'
import type { CreateRunHost } from '#cli/runners/run-host.ts'
import { open, type SessionOptions } from '#cli/session/session.ts'
import { mirrorOf } from '#cli/trackers/mirror.ts'
import { featureId } from '#cli/trackers/tracker.ts'
import { dropLeftovers, inboxOf } from './inbox.ts'
import { refusal } from './refusal.ts'

export type BlockOptions = SessionOptions & {
  ticket?: TicketId | undefined
  reason: string
  createRunHost: CreateRunHost
}

export async function block(given: BlockOptions): Promise<FeatureName> {
  const project = await openProject(given)
  const options = { ...given, feature: featureId(given.feature, project.tracker) }
  await whileTaken(featureLock(project, options.feature), {
    refused: heldBy(options.feature, ' (stop that process, or wait for it to stall)'),
    work: async () => {
      // Warning: a block takes no answer: with the inbox closed, one sent meanwhile is refused by the lock it holds.
      dropLeftovers({ folder: inboxOf(project, options.feature), taking: new Set() }, options.log)
      await refuseRunSession(options, project)
      await blockRun(options, project)
    },
  })
  return options.feature
}

async function refuseRunSession(options: BlockOptions, project: Project): Promise<void> {
  const { feature, env, createRunHost } = options
  const session = await hostedRunSession(feature, { root: project.root, config: project.config, env, createRunHost })
  if (session === undefined) {
    return
  }
  // Warning: a host on this checkout reads the lock this block holds: its own holder is not a run session.
  const own = holderOf(featureLock(project, feature))
  const holder = await session.host.driver(session).catch((error: unknown) => {
    throw error instanceof HolderUnknownError ? new FeatureHeldError(error.message) : error
  })
  if (holder !== undefined && !isOwn(holder, own)) {
    throw new FeatureHeldError(
      heldMessage({ where: session.host.where, feature, ...holder }, ' (stop it, or wait for it to stall)'),
    )
  }
}

const isOwn = (holder: Holder, own: Holder | undefined) =>
  own !== undefined && holder.pid === own.pid && holder.since === own.since

async function blockRun(options: BlockOptions, project: Project): Promise<void> {
  await open(options, {
    project,
    sessions: false,
    spans: false,
    command: 'block',
    feature: options.feature,
    work: async (session) => {
      const records = await readFeatureRecords(session.records, options.feature)
      if (records === undefined) {
        throw new RecordError(
          `feature ${options.feature} has no record to block: \`bernard run ${options.feature}\` starts it`,
        )
      }
      const { ticket, reason } = options
      const event: HumanEvent = { type: 'block', reason }
      const unwritten: string[] = []
      const append: AppendRecord = (owner, line) =>
        session.append(owner, line).catch((error: unknown) => {
          const of = ActorRef.of(owner).label
          unwritten.push(`a ${line.kind} line of ${of}'s record was not written: ${String(error)}`)
        })
      const { run: featureRun, step } = await blockFeature({
        feature: options.feature,
        naming: project.naming,
        records,
        ticket,
        reason,
        append,
        inspect: session.inspect,
        refuse: (view) =>
          refusal(view, { sent: { ...(ticket !== undefined && { ticket }), event }, flags: options.resumeFlags }),
      }).catch((error: unknown) => {
        throw new RecordError(messageOf(error))
      })
      try {
        const to = ticket === undefined ? 'feature' : new ActorRef(options.feature, ticket).label
        session.say(`${to}: block recorded: ${reason}`)
        session.trace({
          type: 'human',
          ...(ticket !== undefined && { ticket }),
          ...(step !== undefined && { step }),
          event: 'block',
        })
        const mirror = mirrorOf(session)
        mirror?.follow(options.feature, featureRun)
        await featureRun.settled()
        await session.records.settled().catch((error: unknown) => {
          unwritten.push(String(error))
        })
        await mirror?.settled()
        if (unwritten.length > 0) {
          throw new RecordError(`the block of ${to} is not on the record: ${unwritten.join('; ')}`)
        }
      } finally {
        await session.records.close()
        featureRun.actor.stop()
      }
    },
  })
}
