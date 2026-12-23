import { join, resolve } from 'node:path'
import type { FactoryConfig } from '@bernard/contracts/config'
import { FeatureName, TicketId } from '@bernard/contracts/ids'
import type { PipelineDefinition } from '@bernard/contracts/pipeline'
import { authorOf, STARTED_BY } from '#cli/author.ts'
import { type CommandLineEvent, eventArgs, parseEvent } from '#cli/command-line-event.ts'
import { loadConfig } from '#cli/config.ts'
import { generatedFeature } from '#cli/feature-name.ts'
import { answerDriven } from '#cli/inbox.ts'
import { askPasting } from '#cli/paste.ts'
import { ask, choose, enter, interactive, pick } from '#cli/pick.ts'
import { preflight } from '#cli/preflight.ts'
import { chosenPipeline, openProject } from '#cli/project.ts'
import { featureTaken, RecordError } from '#cli/records.ts'
import { resume } from '#cli/resume.ts'
import { type RunOptions, run } from '#cli/run/run.ts'
import { startRunSession } from '#cli/run/session.ts'
import { type FeatureStatus, recordedStatus } from '#cli/status.ts'
import { featureId } from '#cli/trackers/tracker.ts'
import type { Cli } from './cli.ts'
import { pickAnswer, pickResumable } from './feature-picks.ts'
import { usage } from './usage.ts'

type FeatureCommand = 'run' | 'resume'

function checkFeatureFlags({ values }: Cli, command: FeatureCommand): void {
  if (values.out !== undefined) {
    usage(`bernard ${command} takes no --out: the project's telemetry keeps its runs, \`bernard view\` shows them`)
  }
  if (command === 'resume' && values.fresh) {
    usage('bernard resume carries the records on: --fresh belongs to bernard run')
  }
  if (command === 'run' && values.ticket !== undefined && !values.fresh) {
    usage(
      'bernard run takes --ticket with --fresh only: it starts that ticket afresh. bernard resume -t sends an event',
    )
  }
  if (command === 'resume' && values.pipeline !== undefined) {
    usage('bernard resume takes no --pipeline: the feature resumes on the pipeline its record names')
  }
  if (values.foreground && values.forward !== undefined) {
    usage(`bernard ${command} forwards no variable in the foreground: --forward belongs to a run session`)
  }
  if (command === 'run' && values['restart-attached']) {
    usage('bernard run takes no --restart-attached: it restarts a step a stopped run left, which bernard resume does')
  }
}

type ChosenPipeline = { name: string; given: string | undefined; feature: PipelineDefinition['feature'] }

async function pipelineOf({ cwd, values }: Cli): Promise<{ config: FactoryConfig; pipeline: ChosenPipeline }> {
  const config = await loadConfig(join(cwd, '.factory'))
  const picked =
    values.pipeline ?? (config.defaultPipeline === undefined && interactive() ? await pickPipeline(config) : undefined)
  const { name, pipeline } = chosenPipeline(config, picked)
  return { config, pipeline: { name, given: picked, feature: pipeline.feature } }
}

async function chooseFeature(
  cli: Cli,
  {
    command,
    given,
    pipelineChoice,
  }: {
    command: FeatureCommand
    given: FeatureName | undefined
    pipelineChoice: { config: FactoryConfig; pipeline: ChosenPipeline } | undefined
  },
) {
  const { cwd, wiring, values } = cli
  const resumable =
    given === undefined && interactive() && command === 'resume'
      ? await pickResumable(cwd, wiring.createRecordReads)
      : undefined
  if (given === undefined && pipelineChoice?.pipeline.feature === 'generated') {
    if (values.fresh) {
      usage('nothing to restart: --fresh needs the feature to restart')
    }
    return { chosen: undefined, feature: await generatedName(cli, pipelineChoice), generated: true }
  }
  const feature =
    given ??
    resumable?.view.feature ??
    (!interactive()
      ? usage(`bernard ${command} needs a feature`)
      : FeatureName.parse(await enter('Feature (slug or tracker key)')))
  return { chosen: resumable, feature, generated: false }
}

async function generatedName(
  { cwd, wiring }: Cli,
  { config, pipeline }: { config: FactoryConfig; pipeline: ChosenPipeline },
): Promise<FeatureName> {
  const records = wiring.createRecordReads(config.adapters.records, {
    root: resolve(cwd),
    features: config.paths.features,
    env: process.env,
  })
  try {
    return await generatedFeature(pipeline.name, {
      now: () => new Date(),
      taken: (feature) => featureTaken(records, feature),
    })
  } finally {
    await records.close()
  }
}

function featureFlagsOf({ values }: Cli): string[] {
  return [
    ...(values.model ? ['-m', values.model] : []),
    ...(values.handoffs ? ['--handoffs'] : []),
    ...(values['upstream-done'] ? ['--upstream-done'] : []),
    ...(values.yes ? ['-y'] : []),
  ]
}

const VARIABLE = /^[A-Za-z_][A-Za-z0-9_]*$/

function forwardedOf({ values }: Cli): Record<string, string> {
  return Object.fromEntries(
    (values.forward ?? []).map((name) => {
      const value = process.env[name]
      if (!VARIABLE.test(name)) {
        usage(`--forward takes a variable's name: ${name}`)
      }
      if (name === STARTED_BY) {
        usage(`--forward ${name}: bernard forwards it itself, the name of who starts the run`)
      }
      if (value === undefined) {
        usage(`--forward ${name}: ${name} is not set in this environment`)
      }
      return [name, value]
    }),
  )
}

function runOptions(
  { values, cwd, wiring }: Cli,
  {
    feature,
    pipeline,
    resumeFlags,
  }: {
    feature: FeatureName
    pipeline: string | undefined
    resumeFlags: string[]
  },
) {
  return {
    cwd,
    feature,
    ...(pipeline !== undefined && { pipeline }),
    resumeFlags,
    ...(values.model && { model: values.model }),
    upstreamDone: values['upstream-done'],
    checked: values.checked,
    handoffs: values.handoffs,
    yes: values.yes,
    ask: interactive() ? ask : undefined,
    prompt: interactive() ? askPasting : undefined,
    choose: interactive() ? choose : undefined,
    restartAttached: values['restart-attached'],
    env: process.env,
    adapterEnvs: wiring.adapterEnvs,
    createRunner: wiring.createRunner,
    createRecords: wiring.createRecords,
    createTelemetry: wiring.createTelemetry,
    findStranded: wiring.findStranded,
    createTracker: wiring.createTracker,
    log: (line: string) => console.log(line),
  }
}

async function pickEvent(
  { values, cwd, wiring }: Cli,
  { command, chosen, feature }: { command: FeatureCommand; chosen: FeatureStatus | undefined; feature: FeatureName },
) {
  return command === 'resume' && !values['upstream-done'] && interactive()
    ? await pickAnswer(
        chosen ??
          (await recordedStatus({
            cwd,
            feature,
            retryLowercase: true,
            createRecordReads: wiring.createRecordReads,
            env: process.env,
          })),
      )
    : undefined
}

function parsedCommand(command: FeatureCommand, values: Cli['values']) {
  const freshTicket = command === 'run' && values.ticket !== undefined ? TicketId.parse(values.ticket) : undefined
  return {
    freshTicket,
    parsed: parseEvent(command, freshTicket === undefined ? values : { ...values, ticket: undefined }),
  }
}

const freshArgs = (values: Cli['values'], ticket: TicketId | undefined) =>
  values.fresh ? ['--fresh', ...(ticket === undefined ? [] : ['-t', ticket])] : []

export async function runFeature(
  cli: Cli,
  { command, given }: { command: FeatureCommand; given: FeatureName | undefined },
) {
  const { values } = cli
  checkFeatureFlags(cli, command)
  const { freshTicket, parsed } = parsedCommand(command, values)
  const forwarded = forwardedOf(cli)
  const pipelineChoice = command === 'run' ? await pipelineOf(cli) : undefined
  const { chosen, feature, generated } = await chooseFeature(cli, { command, given, pipelineChoice })
  if (generated) {
    console.log(`✓ feature ${feature}`)
  }
  const pipeline = pipelineChoice?.pipeline.given
  const event = parsed ?? (await pickEvent(cli, { command, chosen, feature }))
  const flags = featureFlagsOf(cli)
  const options = {
    ...runOptions(cli, { feature, pipeline, resumeFlags: [...flags, ...cli.cwdFlags] }),
    ...(freshTicket !== undefined && { freshTicket }),
  }
  if (command === 'resume' && event !== undefined) {
    await answerTheDriver(cli, { options, event })
  }
  if (!values.foreground) {
    await runInSession(cli, {
      command,
      options,
      forwarded,
      args: [
        command,
        feature,
        ...(pipeline !== undefined ? ['-p', pipeline] : []),
        ...freshArgs(values, freshTicket),
        ...flags,
        ...(event === undefined ? [] : eventArgs(event)),
      ],
    })
    return
  }
  const report =
    command === 'run' ? await run({ ...options, fresh: values.fresh }) : await resume({ ...options, event })
  process.exit(report.status === 'done' ? 0 : 1)
}

async function answerTheDriver(
  { wiring }: Cli,
  { options, event }: { options: RunOptions; event: CommandLineEvent },
): Promise<void> {
  const project = await openProject({ ...options, checked: true })
  const feature = featureId(options.feature, project.tracker)
  const driven = await answerDriven(project, {
    feature,
    sent: event,
    flags: options.resumeFlags,
    createRecordReads: wiring.createRecordReads,
    env: options.env,
  })
  if (driven === undefined) {
    return
  }
  if ('refused' in driven) {
    throw new RecordError(driven.refused)
  }
  console.log(
    `✓ answer sent to process ${driven.driver.pid}, which drives feature ${feature}: it takes it within a tick, from ${driven.written}`,
  )
  process.exit(0)
}

function pickPipeline(config: FactoryConfig): Promise<string> {
  return pick(
    'Pipeline',
    Object.keys(config.pipelines).map((name) => ({ value: name, label: name })),
  )
}

async function runInSession(
  { wiring, cwdFlags }: Cli,
  {
    command,
    options,
    forwarded,
    args,
  }: { command: FeatureCommand; options: RunOptions; forwarded: Record<string, string>; args: string[] },
) {
  const checked = await preflight({
    ...options,
    command,
    checkRunner: wiring.checkRunner,
    createRunHost: wiring.createRunHost,
    createRecordReads: wiring.createRecordReads,
    bernard: [process.execPath, ...process.execArgv, process.argv[1] ?? ''],
  })
  const startedBy = await authorOf(options.cwd, options.env)
  const started = await startRunSession(checked.session, {
    args: [...args, ...(checked.restartAttached ? ['--restart-attached'] : [])],
    forwarded: { ...checked.credentials, [STARTED_BY]: startedBy, ...forwarded },
  })
  if (started.state === 'exited') {
    process.stdout.write(started.log)
    if (started.code !== 0) {
      console.error(`✗ the run session of feature ${checked.feature} ended at once, its output above`)
    }
    process.exit(started.code)
  }
  const attachCommand = ['bernard', 'attach', checked.feature, ...cwdFlags].join(' ')
  console.log(
    `✓ feature ${checked.feature} runs in its run session in ${checked.session.host.where}, process ${started.pid}`,
  )
  console.log(`\`${attachCommand}\` follows it, \`bernard status\` shows it running.`)
  process.exit(0)
}
