#!/usr/bin/env node
import type { FactoryConfig } from '@bernard/contracts/config'
import { readEnv } from '@bernard/contracts/env'
import { FeatureName } from '@bernard/contracts/ids'
import { jsonlTelemetry } from '@bernard/telemetry/jsonl'
import { ASANA_ENV } from './adapters/asana/env.ts'
import { createAsanaTracker } from './adapters/asana/tracker.ts'
import { createAzureDevopsForge } from './adapters/azure-devops/forge.ts'
import { CoderError } from './adapters/coder/cli.ts'
import { CODER_ENV } from './adapters/coder/env.ts'
import { ensureLocalCoder, LOCAL_CODER_URL } from './adapters/coder/local-server.ts'
import { coderRunHost } from './adapters/coder/run/host.ts'
import { createCoderRunMirror } from './adapters/coder/run/mirror.ts'
import { checkCoderRunner, createCoderRunner } from './adapters/coder/runner.ts'
import { createBranchRecordReads } from './adapters/git/record-reads.ts'
import { createBranchRecords } from './adapters/git/records.ts'
import { createBranchTelemetry } from './adapters/git/run-archive.ts'
import { findBranchRunArchive } from './adapters/git/run-archive-reads.ts'
import { GITHUB_TRACKER_ENV } from './adapters/github/env.ts'
import { createGithubForge } from './adapters/github/forge.ts'
import { signInToken } from './adapters/github/token.ts'
import { createGithubTracker } from './adapters/github/tracker.ts'
import { createGitlabForge } from './adapters/gitlab/forge.ts'
import { JIRA_ENV } from './adapters/jira/env.ts'
import { createJiraTracker } from './adapters/jira/tracker.ts'
import { FORGE_ENV } from './adapters/local/env.ts'
import { localRunHost } from './adapters/local/run-host.ts'
import { checkLocalRunner, createLocalRunner } from './adapters/local/runner.ts'
import { strandedAttempts } from './adapters/local/supervisor-here.ts'
import { MONGODB_RECORDS_ENV } from './adapters/mongodb/env.ts'
import { createMongodbRecordReads } from './adapters/mongodb/record-reads.ts'
import { createMongodbRecords } from './adapters/mongodb/records.ts'
import { npmAuditor } from './adapters/npm/audit.ts'
import { pnpmAuditor } from './adapters/pnpm/audit.ts'
import { tmux } from './adapters/tmux/supervisor.ts'
import { UsageError } from './answers/command-line-event.ts'
import { runBlock } from './commands/block.ts'
import type { Cli } from './commands/cli.ts'
import { isCommand } from './commands/command-catalogue.ts'
import { commandOf, parseCommandLine } from './commands/command-line.ts'
import { runMerge, runPull, runReadyForReview } from './commands/delivery.ts'
import { runFeature } from './commands/feature.ts'
import { runInit } from './commands/init.ts'
import { runInterventionsExport } from './commands/interventions.ts'
import { runMaintenanceScope } from './commands/maintenance.ts'
import { MENU, operandOf } from './commands/menu.ts'
import { runOptimiseDigest, runOptimiseStep } from './commands/optimise.ts'
import { runPipeline } from './commands/pipeline.ts'
import { exitOnReviewBundle } from './commands/review-bundle.ts'
import { runSlots } from './commands/slots.ts'
import { runAttach, runStatus } from './commands/status.ts'
import { isSyncRefusal, runSync } from './commands/sync.ts'
import { commandGuide, overview, printUsage, unknownCommand } from './commands/usage.ts'
import { runView } from './commands/view.ts'
import { ConfigError } from './config.ts'
import type { CreateForge } from './forges/forge.ts'
import { FACTORY_VERSION } from './package.ts'
import { FeatureHeldError } from './processes/lock.ts'
import type { CreateRecordReads, CreateRecords } from './records/port.ts'
import { isRecordsRefusal } from './records/records.ts'
import { none } from './runners/none.ts'
import type { CreateRunHost } from './runners/run-host.ts'
import type { FindRunMirror } from './runners/run-mirror.ts'
import type { CheckRunner, CreateRunner, FindStranded } from './runners/runner.ts'
import type { Supervisors } from './runners/supervisor.ts'
import { type CreateTelemetry, runsDir } from './telemetry.ts'
import { interactive, pick } from './terminal/pick.ts'
import type { CreateTracker } from './trackers/tracker.ts'
import { ViewError } from './viewer/view.ts'

const SUPERVISORS: Supervisors = { none, tmux }

const ADAPTER_ENVS = [CODER_ENV, JIRA_ENV, GITHUB_TRACKER_ENV, ASANA_ENV, FORGE_ENV, MONGODB_RECORDS_ENV]

function runnerConfig(config: FactoryConfig['adapters']['runner']): NonNullable<FactoryConfig['adapters']['runner']> {
  if (config === undefined) {
    throw new ConfigError('the project sets no runner: add `adapters.runner` to its factory config')
  }
  return config
}

/** The adapter the project's config names. */
const createRunner: CreateRunner = (given, { context, setup }) => {
  const config = runnerConfig(given)
  if (config.type === 'local') {
    return createLocalRunner(config, { context, setup, supervisors: SUPERVISORS })
  }
  return createCoderRunner(config, {
    context,
    setup: { ...setup, env: readEnv(CODER_ENV, setup.env) },
    supervisors: SUPERVISORS,
  })
}

/** The adapter the project's config names. */
const createRecords: CreateRecords = (config, context) => {
  // Every records type has its case: with `noImplicitReturns`, one left unwired fails to compile.
  switch (config.type) {
    case 'branch':
      return createBranchRecords(config, context)
    case 'mongodb':
      return createMongodbRecords(config, context)
  }
}

/** The adapter the project's config names. */
const createTelemetry: CreateTelemetry = (config, root) => {
  const { telemetry } = config.adapters
  const dir = runsDir(config, root)
  // Every telemetry type has its case: with `noImplicitReturns`, one left unwired fails to compile.
  switch (telemetry.type) {
    case 'jsonl':
      return jsonlTelemetry(dir)
    case 'branch':
      return createBranchTelemetry(telemetry, { root, scratch: config.paths.scratch, dir })
  }
}

/** The adapter the project's config names. */
const createRecordReads: CreateRecordReads = (config, context) => {
  // Every records type has its case: with `noImplicitReturns`, one left unwired fails to compile.
  switch (config.type) {
    case 'branch':
      return createBranchRecordReads(config, context)
    case 'mongodb':
      return createMongodbRecordReads(config, context)
  }
}

const checkRunner: CheckRunner = async (given, { checkout, setup }) => {
  const config = runnerConfig(given)
  if (config.type === 'local') {
    return checkLocalRunner(config, { checkout, setup, supervisors: SUPERVISORS })
  }
  return checkCoderRunner(config, { checkout, setup: { ...setup, env: readEnv(CODER_ENV, setup.env) } })
}

const createRunHost: CreateRunHost = async (given, options) => {
  const config = runnerConfig(given)
  if (config.type === 'local') {
    return localRunHost(config, { ...options, supervisors: SUPERVISORS })
  }
  return coderRunHost(config, options)
}

const findStranded: FindStranded = async (config, found) =>
  config?.type === 'local' ? strandedAttempts(found, SUPERVISORS) : []

const mirrorRuns: FindRunMirror = (config) =>
  config?.type === 'coder'
    ? {
        mirror: createCoderRunMirror(),
        from: 'the feature workspaces on Coder',
        ...(config.local && {
          prepare: ({ env, say }) => ensureLocalCoder({ say, env: readEnv(CODER_ENV, env) }),
        }),
      }
    : undefined

/** The adapter the project's config names, or undefined when it names no tracker. */
const createTracker: CreateTracker = async (config, env) => {
  if (config === undefined) {
    return undefined
  }
  // Every tracker type has its case: with `noImplicitReturns`, one left unwired fails to compile.
  switch (config.type) {
    case 'jira':
      return createJiraTracker(readEnv(JIRA_ENV, env), config)
    case 'github': {
      const token = await signInToken(env)
      return createGithubTracker({ ...readEnv(GITHUB_TRACKER_ENV, env), ...(token && { token }) }, config)
    }
    case 'asana':
      return createAsanaTracker(readEnv(ASANA_ENV, env), config)
  }
}

/** The adapter the project's config names. */
const createForge: CreateForge = (config, context) => {
  // Every forge type has its case: with `noImplicitReturns`, one left unwired fails to compile.
  switch (config.type) {
    case 'github':
      return createGithubForge(context)
    case 'gitlab':
      return createGitlabForge(config, context)
    case 'azure-devops':
      return createAzureDevopsForge(context)
  }
}

function isRefusal(error: unknown): error is Error {
  return (
    isSyncRefusal(error) ||
    isRecordsRefusal(error) ||
    error instanceof CoderError ||
    error instanceof ViewError ||
    error instanceof FeatureHeldError
  )
}

exitOnReviewBundle(process.argv.slice(2))
const { positionals, values } = parseCommandLine()
const cwd = values.cwd ?? process.cwd()
const cli: Cli = {
  values,
  cwd,
  // The commands bernard prints repeat --cwd only when it was given.
  cwdFlags: values.cwd === undefined ? [] : ['-C', values.cwd],
  wiring: {
    createRunner,
    createRecords,
    createTelemetry,
    createRecordReads,
    checkRunner,
    createRunHost,
    findStranded,
    createTracker,
    createForge,
    auditors: [pnpmAuditor, npmAuditor],
    mirrorRuns,
    findRunArchive: findBranchRunArchive,
    adapterEnvs: ADAPTER_ENVS,
    isRefusal,
  },
}

if (values.version) {
  console.log(FACTORY_VERSION)
  process.exit(0)
}

let command: string | undefined

try {
  const resolved = commandOf(positionals)
  const { operands } = resolved
  command = resolved.command
  if (command !== undefined && !isCommand(command)) {
    console.error(unknownCommand(command))
    process.exit(2)
  }
  if (values.help) {
    console.log(command === undefined ? overview() : commandGuide(command))
    process.exit(0)
  }
  command ??= interactive() ? await pick('Command', MENU) : undefined
  if (command === undefined) {
    console.error(overview())
    process.exit(2)
  }
  const operand = operandOf(command, operands)
  const feature = operand === undefined || command === 'slots' ? undefined : FeatureName.parse(operand)
  if (command === 'init') {
    await runInit(cli)
  } else if (command === 'sync') {
    await runSync(cli)
  } else if (command === 'pipeline') {
    await runPipeline(cli)
  } else if (command === 'slots') {
    await runSlots(cli, operand)
  } else if (command === 'run' || command === 'resume') {
    await runFeature(cli, { command, given: feature })
  } else if (command === 'block') {
    await runBlock(cli, feature)
  } else if (command === 'attach') {
    await runAttach(cli, feature)
  } else if (command === 'status') {
    await runStatus(cli, feature)
  } else if (command === 'view') {
    await runView(cli)
  } else if (command === 'merge') {
    await runMerge(cli)
  } else if (command === 'pull') {
    await runPull(cli)
  } else if (command === 'ready-for-review') {
    await runReadyForReview(cli)
  } else if (command === 'coder up') {
    await ensureLocalCoder({ say: (line) => console.log(line), env: readEnv(CODER_ENV, process.env) })
    console.log(`✓ local Coder ready at ${LOCAL_CODER_URL}`)
  } else if (command === 'interventions export') {
    await runInterventionsExport(cli)
  } else if (command === 'optimise digest') {
    await runOptimiseDigest(cli)
  } else if (command === 'optimise scope' || command === 'optimise tickets') {
    await runOptimiseStep(cli, command)
  } else if (command === 'maintenance scope') {
    await runMaintenanceScope(cli)
  }
} catch (error) {
  if (error instanceof UsageError) {
    printUsage(error.message, command)
  }
  if (!isRefusal(error)) {
    throw error
  }
  console.error(`✗ ${error.message}`)
  process.exit(1)
}
