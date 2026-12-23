import { ActorId } from '@bernard/contracts/actor-id'
import type { BranchNaming } from '@bernard/contracts/config/branch-naming'
import type { FeatureName } from '@bernard/contracts/ids'
import { parkedAttempt } from '@bernard/orchestrator/feature/stopped-feature'
import { observeFeature } from '@bernard/orchestrator/record/observe'
import { resumeFeature } from '@bernard/orchestrator/record/record'
import { type Records, type Start, startOf } from '@bernard/orchestrator/record/records'
import { inScope } from '@bernard/orchestrator/session/write-scope'
import type { HumanEvent } from '@bernard/orchestrator/status/answer'
import type { FeatureView } from '@bernard/orchestrator/status/status'
import type { CommandLineEvent } from '#cli/answers/command-line-event.ts'
import { inboxOf } from '#cli/answers/inbox.ts'
import { refusal } from '#cli/answers/refusal.ts'
import { rerunQuestion } from '#cli/answers/waits.ts'
import { authorOf } from '#cli/author.ts'
import { messageOf } from '#cli/errors.ts'
import { recordedPromptProblems } from '#cli/overlay/prompts.ts'
import { heldBy, whileTaken } from '#cli/processes/lock.ts'
import { featureLock, openProject, type Project } from '#cli/project.ts'
import { RecordError, readFeatureRecords } from '#cli/records/records.ts'
import type { RunOptions, RunReport } from '#cli/run/run.ts'
import { type Runner, withHandoffDirs } from '#cli/runners/runner.ts'
import { featureId } from '#cli/trackers/tracker.ts'
import { drive } from './drive.ts'
import { freshStartEvent } from './fresh-start.ts'
import { settleLeftAttempts } from './left-attempts.ts'
import type { SentEvent } from './pulse.ts'
import { open, type Session } from './session.ts'

/**
 * Resumes a feature from its records, on the pipeline it started with (IDR records-and-resume). A human event is checked against
 * the records before the run starts, and sent once they are replayed (IDR failures-and-human-events).
 */
export async function resume(given: RunOptions & { event?: CommandLineEvent | undefined }): Promise<RunReport> {
  const project = await openProject(given)
  const options = { ...given, feature: featureId(given.feature, project.tracker) }
  return whileTaken(featureLock(project, options.feature), {
    refused: heldBy(options.feature),
    work: () => resumeRun(options, project),
  })
}

async function resumeRun(
  options: RunOptions & { event?: CommandLineEvent | undefined },
  project: Project,
): Promise<RunReport> {
  return open(options, {
    project,
    command: 'resume',
    feature: options.feature,
    work: (session) => resumeIn(session, { options, project }),
  })
}

async function resumeIn(
  session: Session,
  { options, project }: { options: RunOptions & { event?: CommandLineEvent | undefined }; project: Project },
): Promise<RunReport> {
  const { runner } = session
  const target = new ActorId(options.feature, options.event?.ticket)
  if (target.ticket !== undefined && options.freshTicket === undefined) {
    // Warning: readied while the records are read, so that the event's line and the step it starts find it ready.
    // A failure is left to that work, which meets it again and stops the run with it.
    void runner.readyWorkingCopy({ actorId: target }).catch(() => undefined)
  }
  const records = await readFeatureRecords(session.records, options.feature)
  if (records === undefined) {
    throw new RecordError(
      `feature ${options.feature} has no record to resume: \`bernard run ${options.feature}\` starts it`,
    )
  }
  const start = startOf(options.feature, records)
  refuseChangedPrompts(project, { feature: options.feature, start })
  session.runsPipeline(start.name)
  const view = await observeFeature({
    feature: options.feature,
    naming: project.naming,
    records,
    createsIssues: session.createsIssues,
  }).catch((error: unknown) => {
    throw new RecordError(messageOf(error))
  })
  await settleLeftAttempts(options, { project, view, say: session.say })
  const { freshTicket } = options
  const fresh =
    freshTicket === undefined
      ? undefined
      : await freshStartEvent(session, {
          options,
          naming: project.naming,
          records,
          actorId: ActorId.forTicket(options.feature, freshTicket),
        })
  const event = await checkedEvent(view, options)
  const sent: SentEvent | undefined =
    fresh ??
    (event === undefined
      ? undefined
      : { actorId: target, event: await withAuthor(event, { project, env: options.env }) })
  if (sent?.actorId.ticket !== undefined && sent.event.type === 'allow') {
    sent.beforeSend = await putBack({
      runner,
      features: project.config.paths.features,
      actorId: sent.actorId,
      naming: project.naming,
      records,
      paths: sent.event.paths,
    })
  }
  const featureRun = resumeFeature({
    feature: options.feature,
    naming: project.naming,
    records,
    runner,
    track: session.tracking({ feature: options.feature, trackerKey: start.trackerKey }),
    append: session.append,
    inspect: session.inspect,
    onCrash: session.onCrash,
  })
  session.trace({
    type: 'run.pipeline',
    pipelineName: featureRun.name,
    pipeline: featureRun.pipeline,
    harness: project.config.harness,
    branches: project.config.branches,
  })
  return drive(featureRun, { session, options, inbox: inboxOf(project, options.feature), sent })
}

function refuseChangedPrompts(project: Project, { feature, start }: { feature: FeatureName; start: Start }): void {
  const problems = recordedPromptProblems(project.config, start)
  if (problems.length === 0) {
    return
  }
  throw new RecordError(
    [
      `feature ${feature} cannot resume: its sessions start from the prompts of the config, which no longer gives the steps of its pipeline "${start.name}" as they were recorded. A resume checks that each recorded agent step is still an agent step, with the same params and the same subagents; a prompt's text is not recorded, so an edit to a prompt's source, or a swap for another prompt with equal params, goes unseen:`,
      ...problems.map((problem) => `- ${problem}`),
      `Put those steps back in the config as they were, or start the feature again from scratch with \`bernard run ${feature} --fresh\``,
    ].join('\n'),
  )
}

async function checkedEvent(
  view: FeatureView,
  options: RunOptions & { event?: CommandLineEvent | undefined },
): Promise<CommandLineEvent | undefined> {
  const { event } = options
  const refused = event === undefined ? undefined : refusal(view, { sent: event, flags: options.resumeFlags })
  if (event === undefined || refused === undefined) {
    return event
  }
  const question = rerunQuestion(view, event.ticket)
  if (question === undefined || options.ask === undefined || !(await options.ask(question))) {
    throw new RecordError(refused)
  }
  return undefined
}

async function withAuthor(
  { event }: CommandLineEvent,
  { project: { root }, env }: { project: Project; env: RunOptions['env'] },
): Promise<HumanEvent> {
  return event.type === 'allow' ? { ...event, by: await authorOf(root, env) } : event
}

/**
 * Checks that the files the parked attempt wrote outside its write scope and the orchestrator restored still apply,
 * for the paths a human allows, and returns what puts them back from the patch kept in its record folder. A patch
 * that no longer applies stops the resume before anything is recorded; the files are put back only once the
 * allowance is about to be sent.
 */
async function putBack(options: {
  runner: Runner
  features: string
  actorId: ActorId
  naming: BranchNaming
  records: Records
  paths: string[]
}): Promise<(() => Promise<void>) | undefined> {
  const { runner, features, actorId, naming, records, paths } = options
  const { workingCopy } = runner
  const parked = await parkedAttempt({ actorId, naming, records })
  if (parked === undefined || !parked.outOfScope || workingCopy === undefined) {
    return undefined
  }
  const covered = parked.restored.filter((path) => paths.some((glob) => inScope(path, glob)))
  if (covered.length === 0) {
    return undefined
  }
  const request = withHandoffDirs(features, parked.request)
  try {
    await workingCopy.applyPatch(request, { paths: covered, check: true })
  } catch (error) {
    throw new RecordError(
      `the changes ${parked.request.step} #${parked.request.attempt} wrote outside its scope cannot be put back, nothing is recorded: ${messageOf(error)}`,
    )
  }
  return () => workingCopy.applyPatch(request, { paths: covered, check: false })
}
