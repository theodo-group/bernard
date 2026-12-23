import { join } from 'node:path'
import { DEFAULT_BRANCH_NAMING } from '@bernard/contracts/config/branch-naming'
import type { HarnessDriver } from '@bernard/orchestrator/ports'
import type { StepOutcome } from '@bernard/orchestrator/step/step'
import { jsonlTelemetry } from '@bernard/telemetry/jsonl'
import { aRunIdentity } from '@bernard/testing/run-identity'
import { aLaunch } from '@bernard/testing/step'
import { createCoderRunner } from '#cli/adapters/coder/runner.ts'
import { createSecrets } from '#cli/secrets.ts'
import { SUPERVISORS } from '#cli-test/helpers/machine/supervisors.ts'
import { coderEnv, remoteOf } from './coder.ts'

export const IDENTITY = aRunIdentity()
export const outcome: StepOutcome = { result: 'passed', decisions: [] }
export const driver: HarnessDriver = {
  command: () => [],
  model: () => undefined,
  effort: () => undefined,
  environment: () => ({}),
  answer: () => ({ outcome, handoff: {} }),
  readable: () => ({}),
}

export const coderRunnerOf = (dir: string) =>
  createCoderRunner(
    { template: 'bernard', repo: remoteOf(dir), supervisor: 'none' },
    {
      context: {
        naming: DEFAULT_BRANCH_NAMING,
        driver,
        launchOf: () => aLaunch(),
        telemetry: jsonlTelemetry(join(dir, 'runs')).start(IDENTITY),
        features: 'docs/features',
        root: dir,
        scratch: 'tmp/factory',
        env: coderEnv(dir),
        secrets: createSecrets([]),
        pollMs: 50,
        onEvent: () => {},
        onFatal: () => {},
      },
      setup: { yes: true, env: {}, say: () => {} },
      supervisors: SUPERVISORS,
    },
  )
