import { join } from 'node:path'
import { ActorId } from '@bernard/contracts/actor-id'
import { DEFAULT_BRANCH_NAMING } from '@bernard/contracts/config/branch-naming'
import { BranchName, FeatureName, HandoffName } from '@bernard/contracts/ids'
import { AttemptRef } from '@bernard/contracts/step/attempt-ref'
import type { HarnessDriver } from '@bernard/orchestrator/ports'
import type { RecordLine } from '@bernard/orchestrator/record/layout'
import { jsonlTelemetry } from '@bernard/telemetry/jsonl'
import { id } from '@bernard/testing/ids'
import { aRunIdentity } from '@bernard/testing/run-identity'
import { aLaunch } from '@bernard/testing/step'
import { describe } from 'vitest'
import { createCoderRunner } from '#cli/adapters/coder/runner.ts'
import { createLocalRunner } from '#cli/adapters/local/runner.ts'
import type { Runner, RunnerContext } from '#cli/runners/runner.ts'
import { createSecrets } from '#cli/secrets.ts'
import { coderEnv, fakeCoder, remoteOf, workspace } from '#cli-test/helpers/fakes/coder.ts'
import { driver, outcome } from '#cli-test/helpers/fakes/driver.ts'
import { GITHUB_SECRET, SECRET } from '#cli-test/helpers/fakes/secrets.ts'
import { git } from '#cli-test/helpers/machine/git.ts'
import { SUPERVISORS } from '#cli-test/helpers/machine/supervisors.ts'
import { remoteOf as localRemoteOf, project } from '#cli-test/helpers/projects/local-project.ts'

const IDENTITY = aRunIdentity()

export const BRANCH = BranchName.parse('ticket/demo-01')

/** A session that answers with a handoff that leaks both kinds of secret. */
const leaking: HarnessDriver = {
  ...driver,
  command: () => ['true'],
  answer: () => ({ outcome, handoff: { summary: `used ${SECRET} and ${GITHUB_SECRET}` } }),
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

export function local(): Fixture {
  const root = project()
  return {
    runner: async (onFatal) => {
      const runner = createLocalRunner(
        { worktree: { copy: [] }, supervisor: 'none' },
        { context: context(root, { onFatal }), setup: { say: () => {} }, supervisors: SUPERVISORS },
      )
      await runner.prepare({ checked: false })
      // The working copies a run has made by its first records, from `main`: a record needs them.
      const attempt = { step: id.defaultStep('implement'), attempt: 1 }
      const step = {
        prompt: { params: {} },
        subagents: [],
        handoff: HandoffName.parse('implement'),
        maxSilence: 60_000,
        baseBranch: id.MAIN_BRANCH,
      }
      await runner.workingCopy?.checkpoint({
        ...step,
        ref: new AttemptRef(ActorId.forTicket(FeatureName.parse('demo'), id.FIRST_TICKET), attempt),
        branch: BRANCH,
      })
      await runner.workingCopy?.checkpoint({
        ...step,
        ref: new AttemptRef(new ActorId(FeatureName.parse('demo')), attempt),
        branch: BranchName.parse('feat/demo'),
      })
      return runner
    },
    featureWork: () => join(root, 'tmp/factory/worktrees/demo'),
    branches: () => [git(root, 'branch', '--list'), git(localRemoteOf(root), 'branch', '--list')].join('\n'),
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
    branches: () => [git(featureWork, 'branch', '--list'), git(remoteOf(dir), 'branch', '--list')].join('\n'),
  }
}

/** What every runner does with a secret, whatever its place. */
export function describeSecrets(name: string, tests: () => void) {
  describe.concurrent(`the ${name} runner’s secrets`, { timeout: 60_000 }, tests)
}
