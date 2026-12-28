import type { FactoryConfig } from '@bernard/contracts/config'
import type { FeatureName } from '@bernard/contracts/ids'
import type { ActionResult, Actions } from '@bernard/viewer/shared/actions'
import { answerRefusal } from '#cli/answers/answer-refusal.ts'
import { commandLineEvent, eventArgs } from '#cli/answers/command-line-event.ts'
import { answerDriven } from '#cli/answers/inbox.ts'
import type { CreateRecordReads } from '#cli/records/port.ts'
import { leftAttempts } from '#cli/session/left-attempts.ts'
import { recordedStatus } from '#cli/status.ts'

export async function resumeArguments(
  feature: FeatureName,
  {
    root,
    ticket,
    event,
    createRecordReads,
    env,
  }: { root: string; createRecordReads: CreateRecordReads; env: Record<string, string | undefined> } & Pick<
    Parameters<Actions['resume']>[0],
    'ticket' | 'event'
  >,
): Promise<string[] | ActionResult> {
  const status = await recordedStatus({ cwd: root, feature, createRecordReads, env })
  if (status === undefined) {
    return { refused: `feature ${feature} has no record to resume: start a new run of it`, why: 'refused' }
  }
  return event === undefined ? [] : eventArgs(commandLineEvent(ticket, event))
}

export async function answerRefused(
  feature: FeatureName,
  {
    root,
    ticket,
    event,
    flags,
    createRecordReads,
    env,
  }: {
    root: string
    flags: string[]
    createRecordReads: CreateRecordReads
    env: Record<string, string | undefined>
  } & Pick<Parameters<Actions['resume']>[0], 'ticket' | 'event'>,
): Promise<ActionResult | undefined> {
  if (event === undefined) {
    return undefined
  }
  const status = await recordedStatus({ cwd: root, feature, retryLowercase: true, createRecordReads, env })
  // Warning: the event is checked by the resume it launches, which pushes what a stopped run left unpushed first.
  if (status === undefined || leftAttempts(status.view).length > 0) {
    return undefined
  }
  const refused = answerRefusal(status.view, { ticket, answer: event, flags })
  return refused === undefined ? undefined : { refused, why: 'refused' }
}

export async function answerTheDriver(
  feature: FeatureName,
  {
    root,
    config,
    ticket,
    event,
    flags,
    createRecordReads,
    env,
  }: {
    root: string
    config: FactoryConfig
    flags: string[]
    createRecordReads: CreateRecordReads
    env: Record<string, string | undefined>
  } & Pick<Parameters<Actions['resume']>[0], 'ticket' | 'event'>,
): Promise<ActionResult | undefined> {
  if (event === undefined) {
    return undefined
  }
  const driven = await answerDriven(
    { root, config },
    { feature, sent: commandLineEvent(ticket, event), flags, createRecordReads, env },
  )
  if (driven === undefined) {
    return undefined
  }
  return 'refused' in driven ? { refused: driven.refused, why: 'refused' } : { answered: feature }
}
