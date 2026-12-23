import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { DEFAULT_BRANCH_NAMING } from '@bernard/contracts/config/branch-naming'
import { BranchName, FeatureName, HandoffName } from '@bernard/contracts/ids'
import type { HarnessDriver } from '@bernard/orchestrator/ports'
import type { RecordLine } from '@bernard/orchestrator/record/layout'
import type { StepOutcome } from '@bernard/orchestrator/step/step'
import { jsonlTelemetry } from '@bernard/telemetry/jsonl'
import { id } from '@bernard/testing/ids'
import { aRunIdentity } from '@bernard/testing/run-identity'
import { aLaunch } from '@bernard/testing/step'
import { tempFolder } from '@bernard/testing/temp-folder'
import { describe } from 'vitest'
import { createCoderRunner } from '#cli/adapters/coder/runner.ts'
import { createLocalRunner } from '#cli/adapters/local/runner.ts'
import type { Runner, RunnerContext } from '#cli/runners/runner.ts'
import { createSecrets } from '#cli/secrets.ts'
import { coderEnv, fakeCoder, remoteOf, run, workspace } from '#cli-test/helpers/fakes/coder.ts'
import { SUPERVISORS } from '#cli-test/helpers/machine/supervisors.ts'

const IDENTITY = aRunIdentity()

export const outcome: StepOutcome = { result: 'passed', decisions: [] }
export const SECRET = 'a-very-long-token-value'
export const GITHUB_SECRET = `ghp_${'a1B2'.repeat(6)}`
export const AWS_KEY = `AKIA${'IOSFODNN7EXAMPLE'}`
export const BRANCH = BranchName.parse('ticket/demo-01')

/** A session that answers with a handoff that leaks both kinds of secret. */
const leaking: HarnessDriver = {
  model: () => undefined,
  effort: () => undefined,
  command: () => ['true'],
  environment: () => ({}),
  answer: () => ({ outcome, handoff: { summary: `used ${SECRET} and ${GITHUB_SECRET}` } }),
  readable: () => ({}),
}

/** A runner of one adapter, on a ticket's branch, and how to look at what it committed and pushed. */
export interface Fixture {
  /** The runner, given the secret of a variable, and the fatal errors it reports. */
  runner: (onFatal: (error: Error) => void) => Promise<Runner>
  /** The feature's working copy, once the runner has made it. */
  featureWork: () => string
  /** The names of every branch, local and on the remote. */
  branches: () => string
}

export const resultLine = {
  kind: 'result',
  step: id.defaultStep('implement'),
  attempt: 1,
  outcome,
} satisfies RecordLine
// biome-ignore lint/style/noProcessEnv: the sessions find git and the shell on the machine's PATH
const machine = process.env

const context = (
  dir: string,
  { onFatal, env = machine }: { onFatal: (error: Error) => void; env?: Record<string, string | undefined> },
): RunnerContext => ({
  naming: DEFAULT_BRANCH_NAMING,
  driver: leaking,
  launchOf: () => aLaunch(),
  telemetry: jsonlTelemetry(join(dir, 'runs')).start(IDENTITY),
  features: 'docs/features',
  root: dir,
  scratch: 'tmp/factory',
  env,
  secrets: createSecrets([{ name: 'DEMO_SECRET', value: SECRET }]),
  pollMs: 50,
  onEvent: () => {},
  onFatal,
})

function localSeeded(): { root: string; remote: string } {
  const root = tempFolder('bernard-secrets-')
  const git = (...args: string[]) => run(root, ...args)
  git('init', '-q', '-b', 'main')
  git('config', 'user.name', 'Bernard')
  git('config', 'user.email', 'bernard@example.com')
  writeFileSync(join(root, '.gitignore'), 'tmp/\n')
  writeFileSync(join(root, 'README.md'), 'hello\n')
  git('add', '-A')
  git('commit', '-q', '-m', 'init')
  const remote = tempFolder('bernard-secrets-remote-')
  run(remote, 'init', '-q', '--bare', '-b', 'main')
  git('remote', 'add', 'origin', remote)
  git('push', '-q', '-u', 'origin', 'main')
  return { root, remote }
}

export function local(): Fixture {
  const { root, remote } = localSeeded()
  run(root, 'remote', 'set-url', 'origin', remote)
  return {
    runner: async (onFatal) => {
      const runner = createLocalRunner(
        { worktree: { copy: [] }, supervisor: 'none' },
        { context: context(root, { onFatal }), setup: { say: () => {} }, supervisors: SUPERVISORS },
      )
      await runner.prepare({ checked: false })
      // The working copies a run has made by its first records, from `main`: a record needs them.
      const step = {
        step: id.defaultStep('implement'),
        prompt: { params: {} },
        subagents: [],
        handoff: HandoffName.parse('implement'),
        maxSilence: 60_000,
        attempt: 1,
        baseBranch: id.MAIN_BRANCH,
      }
      await runner.workingCopy?.checkpoint({
        ...step,
        feature: FeatureName.parse('demo'),
        ticket: id.FIRST_TICKET,
        branch: BRANCH,
      })
      await runner.workingCopy?.checkpoint({
        ...step,
        feature: FeatureName.parse('demo'),
        branch: BranchName.parse('feat/demo'),
      })
      return runner
    },
    featureWork: () => join(root, 'tmp/factory/worktrees/demo'),
    branches: () => [run(root, 'branch', '--list'), run(remote, 'branch', '--list')].join('\n'),
  }
}

export function coder(): Fixture {
  const dir = fakeCoder()
  workspace(dir, { name: 'demo-01', branch: BRANCH })
  const featureWork = workspace(dir, { name: 'demo-plan', branch: 'feat/demo' })
  return {
    runner: async (onFatal) =>
      createCoderRunner(
        { template: 'bernard', repo: remoteOf(dir), supervisor: 'none' },
        {
          context: context(dir, { onFatal, env: coderEnv(dir) }),
          setup: { yes: true, env: {}, say: () => {} },
          supervisors: SUPERVISORS,
        },
      ),
    featureWork: () => featureWork,
    branches: () => [run(featureWork, 'branch', '--list'), run(remoteOf(dir), 'branch', '--list')].join('\n'),
  }
}

/** What every runner does with a secret, whatever its place. */
export function describeSecrets(name: string, tests: () => void) {
  describe.concurrent(`the ${name} runner’s secrets`, { timeout: 60_000 }, tests)
}
