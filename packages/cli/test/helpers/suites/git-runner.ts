import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { type BranchNaming, DEFAULT_BRANCH_NAMING } from '@bernard/contracts/config/branch-naming'
import type { HarnessDriver } from '@bernard/orchestrator/ports'
import { jsonlTelemetry } from '@bernard/telemetry/jsonl'
import { aRunIdentity } from '@bernard/testing/run-identity'
import { aLaunch } from '@bernard/testing/step'
import { tmux } from '#cli/adapters/tmux/supervisor.ts'
import type { Exec } from '#cli/processes/process.ts'
import type { createGitRunner, Place } from '#cli/runners/git/git.ts'
import { none } from '#cli/runners/none.ts'
import type { RunnerEvent } from '#cli/runners/runner.ts'
import type { ShellOptions } from '#cli/runners/shell.ts'
import { createSecrets } from '#cli/secrets.ts'

const driver: HarnessDriver = {
  command: () => [],
  model: () => undefined,
  effort: () => undefined,
  environment: () => ({}),
  answer: () => ({ outcome: { result: 'passed', decisions: [] }, handoff: {} }),
  readable: () => ({}),
}

export const done = (override: Partial<Exec> = {}): Exec => ({
  code: 0,
  stdout: '',
  stderr: '',
  timedOut: false,
  ...override,
})

export function gitRunnerSetup(
  shell: (script: string, options?: ShellOptions) => Exec,
  naming: BranchNaming = DEFAULT_BRANCH_NAMING,
) {
  const timeouts: (number | undefined)[] = []
  const scripts: string[] = []
  const events: RunnerEvent[] = []
  const place: Place = {
    name: ({ ticket }) => (ticket === undefined ? 'invoices' : `invoices-${ticket}`),
    prepare: async () => {},
    shell: async (_owner, { script, ...options }) => {
      timeouts.push(options.timeout)
      scripts.push(script)
      return shell(script, options)
    },
    supervisor: async () => none,
    supervisors: { none, tmux },
    ticketBranches: 'local',
    runner: 'local',
    release: async () => {},
    park: async () => {},
    releaseFeature: async () => {},
    parkFeature: async () => {},
    discard: async () => {},
  }
  const options: Parameters<typeof createGitRunner>[1] = {
    naming,
    driver,
    launchOf: () => aLaunch(),
    telemetry: jsonlTelemetry(join(tmpdir(), 'git-test-runs')).start(aRunIdentity()),
    features: 'docs/features',
    root: '/tmp',
    scratch: 'tmp/factory',
    env: {},
    secrets: createSecrets([]),
    onEvent: (event) => events.push(event),
    onFatal: () => {},
  }
  return { place, options, timeouts, scripts, events }
}
