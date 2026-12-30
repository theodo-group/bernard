import { resolve } from 'node:path'
import type { FactoryConfig } from '@bernard/contracts/config'
import type { FeatureName } from '@bernard/contracts/ids'
import type { ActionResult, Actions } from '@bernard/viewer/shared/actions'
import type { CreateRecordReads } from '#cli/records/port.ts'
import { LaunchDroppedError, queuedLaunch, startedIn } from '#cli/run/launch.ts'
import type { RunOptions } from '#cli/run/run.ts'
import type { CreateRunHost, RunSessionStart } from '#cli/runners/run-host.ts'
import type { CheckRunner } from '#cli/runners/runner.ts'
import type { CreateWorkspaceSlots } from '#cli/runners/working-copy/feature-slot.ts'
import { createLaunches, type LaunchSteps } from '#cli/session/launches.ts'
import { type Preflight, preflight } from '#cli/session/preflight.ts'
import { recordedStatus } from '#cli/status.ts'
import { viewerDrivers } from './drivers.ts'
import { excerptOf } from './excerpt.ts'
import { generatedNames } from './generated-names.ts'
import { RefusedLaunch, refusalResult } from './refusal-result.ts'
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
  createWorkspaceSlots: CreateWorkspaceSlots
  closing: AbortSignal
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
  const started = await startedIn(checked, { startedBy: async () => user, args, forwarded: {} })
  if (started.state === 'exited' && started.code !== 0) {
    steps.failed(started.code, started.log)
    return { refused: excerptOf(started.log, started.code), why: 'refused' }
  }
  boot(started, steps)
  return { started: checked.feature }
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
  options.closing.addEventListener(
    'abort',
    () => {
      for (const feature of launches.notSpawned()) {
        options.warn(`feature ${feature}: ${new LaunchDroppedError().message}`)
      }
    },
    { once: true },
  )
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
    try {
      const early = await before()
      if (early !== undefined) {
        throw new RefusedLaunch(early)
      }
      let decided: string[] = []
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
        launchSlot: async (launch) => {
          const asked = await args(launch.feature)
          if (!Array.isArray(asked)) {
            throw new RefusedLaunch(asked)
          }
          decided = asked
          const slot = await queuedLaunch(launch, { ...options, signal: options.closing, onQueued: steps.queued })
          steps.unqueued()
          return slot
        },
      })
      if (options.closing.aborted) {
        checked.slot?.release()
        throw new LaunchDroppedError()
      }
      return await spawn(checked, {
        steps,
        user: options.user,
        args: [command, feature, ...decided],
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
