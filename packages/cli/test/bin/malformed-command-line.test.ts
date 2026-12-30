import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { FeatureName } from '@bernard/contracts/ids'
import { tempFolder } from '@bernard/testing/temp-folder'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createGithubForge } from '#cli/adapters/github/forge.ts'
import { UsageError } from '#cli/answers/command-line-event.ts'
import { runMerge, runPull, runReadyForReview } from '#cli/commands/delivery/delivery.ts'
import { runInit } from '#cli/commands/factory/init.ts'
import { runPipeline } from '#cli/commands/factory/pipeline.ts'
import { runFeature } from '#cli/commands/feature/feature.ts'
import type { Cli } from '#cli/commands/line/cli.ts'
import { parseCommandLine } from '#cli/commands/line/command-line.ts'

const unwired = () => {
  throw new Error('a malformed command line is refused before anything is wired')
}

function cliOf(args: string[], cwd = tempFolder('factory-command-line-')): Cli {
  const { values } = parseCommandLine(args)
  return {
    values,
    cwd,
    cwdFlags: [],
    wiring: {
      createRunner: unwired,
      createRecords: unwired,
      createTelemetry: unwired,
      createRecordReads: unwired,
      checkRunner: unwired,
      createRunHost: unwired,
      createWorkspaceSlots: unwired,
      findStranded: unwired,
      createTracker: unwired,
      createForge: (_, context) => createGithubForge(context),
      auditors: [],
      mirrorRuns: unwired,
      findRunArchive: unwired,
      adapterEnvs: [],
      isRefusal: (error): error is Error => error instanceof Error,
    },
  }
}

function project(): string {
  const cwd = tempFolder('factory-command-line-')
  mkdirSync(join(cwd, '.factory'))
  writeFileSync(
    join(cwd, '.factory/factory.config.ts'),
    `export default { harness: 'claude-code', project: { name: 'Acme' }, adapters: { forge: { type: 'github' } } }\n`,
  )
  return cwd
}

const invoices = FeatureName.parse('invoices')

afterEach(() => {
  vi.unstubAllEnvs()
})

describe('a malformed command line', () => {
  it.each([
    ['a harness', ['--harness', 'cursor', '--forge', 'github']],
    ['a forge', ['--harness', 'pi', '--forge', 'bitbucket']],
    ['a forge, explicitly', ['--harness', 'pi']],
  ])('asks init for %s it knows', async (_, options) => {
    await expect(runInit(cliOf([...options, '--name', 'Acme']))).rejects.toThrow(
      new UsageError(
        'bernard init needs --harness claude-code, pi, copilot, --forge github, gitlab, azure-devops, and --name',
      ),
    )
  })

  it.each([
    ['merge', runMerge],
    ['pull', runPull],
    ['ready-for-review', runReadyForReview],
  ])('asks %s for the request of its command step', async (command, run) => {
    vi.stubEnv('BERNARD_REQUEST', undefined)

    await expect(run(cliOf([], project()))).rejects.toThrow(
      new UsageError(`bernard ${command} runs as a command step: $BERNARD_REQUEST is not set`),
    )
  })

  it('takes an empty $BERNARD_REQUEST for one that is not set', async () => {
    vi.stubEnv('BERNARD_REQUEST', '')

    await expect(runMerge(cliOf([], project()))).rejects.toThrow(
      new UsageError('bernard merge runs as a command step: $BERNARD_REQUEST is not set'),
    )
  })

  it('asks for the feature to resume', async () => {
    await expect(runFeature(cliOf([]), { command: 'resume', given: undefined })).rejects.toThrow(
      new UsageError('bernard resume needs a feature'),
    )
  })

  it.each([
    {
      title: 'to resume a feature fresh',
      command: 'resume',
      options: ['--fresh'],
      error: 'bernard resume carries the records on: --fresh belongs to bernard run',
    },
    {
      title: '--pipeline on resume: the record names the pipeline',
      command: 'resume',
      options: ['--pipeline', 'main'],
      error: 'bernard resume takes no --pipeline: the feature resumes on the pipeline its record names',
    },
    {
      title: 'two events on resume',
      command: 'resume',
      options: ['--approve', '--retry'],
      error: 'bernard resume sends one human event per call: --approve, --retry',
    },
    {
      title: 'a ticket without an event on resume',
      command: 'resume',
      options: ['--ticket', '01'],
      error:
        '--ticket names whom an event goes to: add --approve, --request-changes, --merged, --retry, --allow, --answer or --keep',
    },
    {
      title: 'an answer without its decision on resume',
      command: 'resume',
      options: ['--answer', 'EUR'],
      error: '--answer takes <decisionId>=<text>: EUR',
    },
    {
      title: 'two answers to one decision on resume',
      command: 'resume',
      options: ['--answer', 'q1=EUR', '--answer', 'q1=USD'],
      error: '--answer answers each decision once: q1',
    },
    {
      title: 'answers and kept decisions at once on resume',
      command: 'resume',
      options: ['--answer', 'q1=EUR', '--keep'],
      error: 'bernard resume sends one human event per call: --answer, --keep',
    },
    {
      title: 'an event on run: a run answers no human',
      command: 'run',
      options: ['--approve'],
      error: '--approve belongs to bernard resume: a run answers no human',
    },
    {
      title: 'a ticket without --fresh on a run',
      command: 'run',
      options: ['--ticket', '01'],
      error:
        'bernard run takes --ticket with --fresh only: it starts that ticket afresh. bernard resume -t sends an event',
    },
    {
      title: 'a ticket started afresh on a resume',
      command: 'resume',
      options: ['--ticket', '01', '--fresh'],
      error: 'bernard resume carries the records on: --fresh belongs to bernard run',
    },
    {
      title: '--restart-attached on a run: only a resume restarts a step a stopped run left',
      command: 'run',
      options: ['--restart-attached'],
      error:
        'bernard run takes no --restart-attached: it restarts a step a stopped run left, which bernard resume does',
    },
    {
      title: '--out on a run: the project’s telemetry keeps its runs',
      command: 'run',
      options: ['--out', 'runs'],
      error: "bernard run takes no --out: the project's telemetry keeps its runs, `bernard view` shows them",
    },
    {
      title: 'a variable forwarded to a run in the foreground',
      command: 'run',
      options: ['--foreground', '--forward', 'GH_TOKEN'],
      error: 'bernard run forwards no variable in the foreground: --forward belongs to a run session',
    },
    {
      title: 'to forward a variable this environment does not set',
      command: 'resume',
      options: ['--forward', 'BERNARD_NEVER_SET'],
      error: '--forward BERNARD_NEVER_SET: BERNARD_NEVER_SET is not set in this environment',
    },
    {
      title: 'to forward what is not a variable name',
      command: 'run',
      options: ['--forward', 'GH_TOKEN=secret'],
      error: "--forward takes a variable's name: GH_TOKEN=secret",
    },
    {
      title: 'to forward the name of who starts the run, which bernard forwards itself',
      command: 'run',
      options: ['--forward', 'BERNARD_STARTED_BY'],
      error: '--forward BERNARD_STARTED_BY: bernard forwards it itself, the name of who starts the run',
    },
    {
      title: 'to forward the limit of workspaces, which bernard forwards itself',
      command: 'resume',
      options: ['--forward', 'BERNARD_MAX_WORKSPACES'],
      error:
        "--forward BERNARD_MAX_WORKSPACES: bernard forwards it itself, the limit of workspaces of this machine's config",
    },
    {
      title: 'to forward a name of who starts the run given with its value',
      command: 'resume',
      options: ['--forward', 'BERNARD_STARTED_BY=Mallory'],
      error: "--forward takes a variable's name: BERNARD_STARTED_BY=Mallory",
    },
  ] as const)('refuses $title', async ({ command, options, error }) => {
    await expect(runFeature(cliOf([...options]), { command, given: invoices })).rejects.toThrow(new UsageError(error))
  })

  it('refuses --default with --pipeline', async () => {
    await expect(runPipeline(cliOf(['--default', '--pipeline', 'main']))).rejects.toThrow(
      new UsageError('bernard pipeline takes --default or --pipeline, not both'),
    )
  })
})
