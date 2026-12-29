import { resolve } from 'node:path'
import type { FactoryConfig } from '@bernard/contracts/config'
import type { FeatureName } from '@bernard/contracts/ids'
import type { ActionResult, Actions } from '@bernard/viewer/shared/actions'
import { STARTED_BY } from '#cli/author.ts'
import { CredentialsError } from '#cli/credentials/credentials.ts'
import { FeatureHeldError } from '#cli/processes/lock.ts'
import type { CreateRecordReads } from '#cli/records/port.ts'
import type { RunOptions } from '#cli/run/run.ts'
import { startRunSession } from '#cli/run/session.ts'
import { StrandedError } from '#cli/runners/missing-supervisor.ts'
import type { CreateRunHost, RunSessionStart } from '#cli/runners/run-host.ts'
import type { CheckRunner } from '#cli/runners/runner.ts'
import { createLaunches, type LaunchSteps } from '#cli/session/launches.ts'
import { type Preflight, preflight } from '#cli/session/preflight.ts'
import { recordedStatus } from '#cli/status.ts'
import { MissingVariablesError } from '#cli/trackers/missing-variables.ts'
import { viewerDrivers } from './drivers.ts'
import { excerptOf } from './excerpt.ts'
import { generatedNames } from './generated-names.ts'
import { answerRefused, answerTheDriver, resumeArguments } from './resume.ts'
import { trackerIssues } from './tracker-issues.ts'

export interface ViewerActionsOptions
  extends Pick<
    RunOptions,
    | 'cwd'
    | 'env'
    | 'adapterEnvs'
    | 'createRunner'
    | 'createRecords'
    | 'createTelemetry'
    | 'createTracker'
    | 'findStranded'
    | 'log'
  > {
  checkRunner: CheckRunner
  createRunHost: CreateRunHost
  createRecordReads: CreateRecordReads
  bernard: string[]
  user: string
  isRefusal: (error: unknown) => error is Error
  now?: () => number
  warn: (line: string) => void
}

function boot(started: RunSessionStart, steps: LaunchSteps): void {
  if (started.state === 'exited') {
    steps.booting(undefined, Promise.resolve(started.code))
  } else {
    steps.booting(started.pid, started.ended())
  }
}

async function spawn(
  checked: Preflight,
  { steps, args, user }: { steps: LaunchSteps; args: string[]; user: string },
): Promise<ActionResult> {
  steps.spawning(checked.feature, checked.log)
  const started = await startRunSession(checked.session, {
    args,
    forwarded: { ...checked.credentials, [STARTED_BY]: user },
  })
  if (started.state === 'exited' && started.code !== 0) {
    steps.failed(started.code, started.log)
    return { refused: excerptOf(started.log, started.code), why: 'refused' }
  }
  boot(started, steps)
  return { started: checked.feature }
}

function refusalResult(error: unknown, isRefusal: (error: unknown) => error is Error): ActionResult | undefined {
  if (error instanceof StrandedError) {
    return {
      refused: error.message,
      why: 'stranded',
      ...(error.install !== undefined && { install: error.install }),
    }
  }
  if (error instanceof FeatureHeldError) {
    return { refused: error.message, why: 'driven' }
  }
  if (error instanceof CredentialsError) {
    return {
      refused: `${error.message}; or restart \`bernard view\` at a terminal: it logs in as it starts`,
      why: 'refused',
    }
  }
  if (error instanceof MissingVariablesError) {
    return {
      refused: `${error.needed} in the environment of \`bernard view\`, then restart it`,
      why: 'refused',
      guide: error.guide,
    }
  }
  if (isRefusal(error)) {
    return { refused: error.message, why: 'refused' }
  }
  return undefined
}

async function runArguments(
  feature: FeatureName,
  {
    root,
    pipeline,
    fresh,
    createRecordReads,
    env,
  }: {
    root: string
    pipeline: string | undefined
    fresh: boolean | undefined
    createRecordReads: CreateRecordReads
    env: Record<string, string | undefined>
  },
): Promise<string[] | ActionResult> {
  if (!fresh && (await recordedStatus({ cwd: root, feature, createRecordReads, env })) !== undefined) {
    return {
      refused: `feature ${feature} has a record: resume it, or start it again from scratch`,
      why: 'recorded',
    }
  }
  return [...(pipeline !== undefined ? ['-p', pipeline] : []), ...(fresh ? ['--fresh'] : [])]
}

export function viewerActions(config: FactoryConfig, options: ViewerActionsOptions): Actions {
  const root = resolve(options.cwd)
  const flags = ['-C', root]
  const launches = createLaunches()
  const names = generatedNames(config, {
    root,
    createRecordReads: options.createRecordReads,
    createRunHost: options.createRunHost,
    env: options.env,
    ...(options.now !== undefined && { now: options.now }),
  })

  const start = async (
    { launch, command, feature }: { launch: string; command: 'run' | 'resume'; feature: FeatureName },
    {
      before = async () => undefined,
      args,
      pipeline,
      restartAttached = false,
    }: {
      before?: () => Promise<ActionResult | undefined>
      args: (feature: FeatureName) => Promise<string[] | ActionResult>
      pipeline?: string | undefined
      restartAttached?: boolean
    },
  ): Promise<ActionResult> => {
    const steps = launches.begin(launch, { command, feature })
    const refuse = (result: ActionResult) => {
      steps.forget()
      return result
    }
    try {
      const early = await before()
      if (early !== undefined) {
        return refuse(early)
      }
      const checked = await preflight({
        ...options,
        cwd: root,
        feature,
        ...(pipeline !== undefined && { pipeline }),
        command,
        upstreamDone: false,
        handoffs: false,
        yes: false,
        checked: false,
        resumeFlags: flags,
        ask: undefined,
        prompt: undefined,
        choose: undefined,
        restartAttached,
      })
      const decided = await args(checked.feature)
      if (!Array.isArray(decided)) {
        return refuse(decided)
      }
      return await spawn(checked, {
        steps,
        user: options.user,
        args: [command, feature, ...decided, ...(checked.restartAttached ? ['--restart-attached'] : [])],
      })
    } catch (error) {
      steps.forget()
      const result = refusalResult(error, options.isRefusal)
      if (result === undefined) {
        throw error
      }
      return result
    }
  }

  const listIssues = trackerIssues(config.adapters.tracker, {
    env: options.env,
    createTracker: options.createTracker,
    openRecords: () =>
      options.createRecordReads(config.adapters.records, {
        root,
        scratch: config.paths.scratch,
        features: config.paths.features,
        env: options.env,
      }),
    warn: options.warn,
  })

  return {
    pipelines: {
      names: Object.keys(config.pipelines),
      defaultPipeline: config.defaultPipeline,
      generated: Object.entries(config.pipelines)
        .filter(([, pipeline]) => pipeline.feature === 'generated')
        .map(([name]) => name),
    },
    ...(listIssues !== undefined && { trackerIssues: listIssues }),
    launches: launches.list,
    dismiss: launches.dismiss,
    ...viewerDrivers(config, {
      root,
      env: options.env,
      createRunHost: options.createRunHost,
      now: options.now ?? Date.now,
    }),
    run: async ({ launch, feature: given, pipeline, fresh }) => {
      try {
        return await names.launch({ feature: given, pipeline, fresh }, (feature) =>
          start(
            { launch, command: 'run', feature },
            {
              args: (checked) =>
                runArguments(checked, {
                  root,
                  pipeline,
                  fresh,
                  createRecordReads: options.createRecordReads,
                  env: options.env,
                }),
              pipeline,
            },
          ),
        )
      } catch (error) {
        const result = refusalResult(error, options.isRefusal)
        if (result === undefined) {
          throw error
        }
        return result
      }
    },
    resume: ({ launch, feature, ticket, event, restartAttached }) =>
      start(
        { launch, command: 'resume', feature },
        {
          before: async () => {
            const answering = {
              root,
              ticket,
              event,
              flags,
              createRecordReads: options.createRecordReads,
              env: options.env,
            }
            return (await answerTheDriver(feature, { ...answering, config })) ?? answerRefused(feature, answering)
          },
          args: (checked) =>
            resumeArguments(checked, {
              root,
              ticket,
              event,
              createRecordReads: options.createRecordReads,
              env: options.env,
            }),
          restartAttached: restartAttached === true,
        },
      ),
  }
}
