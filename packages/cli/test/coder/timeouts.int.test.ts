import { join } from 'node:path'
import { ActorId } from '@bernard/contracts/actor-id'
import { DEFAULT_BRANCH_NAMING } from '@bernard/contracts/config/branch-naming'
import { BranchName, FeatureName } from '@bernard/contracts/ids'
import type { HarnessDriver } from '@bernard/orchestrator/ports'
import { jsonlTelemetry } from '@bernard/telemetry/jsonl'
import { id } from '@bernard/testing/ids'
import { aRunIdentity } from '@bernard/testing/run-identity'
import { aLaunch, anAttemptRef, aStepRequest } from '@bernard/testing/step'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createCoderRunner } from '#cli/adapters/coder/runner.ts'
import { exec } from '#cli/processes/process.ts'
import { createSecrets } from '#cli/secrets.ts'
import { coderEnv, fakeCoder, remoteOf, workspace } from '#cli-test/helpers/fakes/coder.ts'
import { SUPERVISORS } from '#cli-test/helpers/machine/supervisors.ts'

vi.mock('#cli/processes/process.ts', async (original) => {
  const module = await original<typeof import('#cli/processes/process.ts')>()
  return { ...module, exec: vi.fn(module.exec) }
})

let dir: string

beforeEach(() => {
  dir = fakeCoder()
  vi.mocked(exec).mockClear()
})

const driver: HarnessDriver = {
  command: () => [],
  model: () => undefined,
  effort: () => undefined,
  environment: () => ({}),
  answer: () => ({ outcome: { result: 'passed', decisions: [] }, handoff: {} }),
  readable: () => ({}),
}

describe('the Coder runner’s working copy', () => {
  it('runs changedSince and restore under the timeout the caller passes, and the other scripts under five minutes', async () => {
    const request = aStepRequest({
      ref: anAttemptRef({ actorId: ActorId.forTicket(FeatureName.parse('demo'), id.FIRST_TICKET) }),
      branch: BranchName.parse('ticket/demo-01'),
    })
    workspace(dir, { name: 'demo-01', branch: 'ticket/demo-01' })
    const runner = createCoderRunner(
      { template: 'bernard', repo: remoteOf(dir), supervisor: 'none' },
      {
        context: {
          naming: DEFAULT_BRANCH_NAMING,
          driver,
          launchOf: () => aLaunch(),
          telemetry: jsonlTelemetry(join(dir, 'runs')).start(aRunIdentity()),
          features: 'docs/features',
          root: dir,
          scratch: 'tmp/factory',
          env: coderEnv(dir),
          secrets: createSecrets([]),
          onEvent: () => {},
          onFatal: () => {},
        },
        setup: { yes: true, env: {}, say: () => {} },
        supervisors: SUPERVISORS,
      },
    )
    const workingCopy = runner.workingCopy
    const sshTimeouts = () =>
      vi
        .mocked(exec)
        .mock.calls.filter(([command, { args }]) => command === 'coder' && args[0] === 'ssh')
        .map(([, options]) => options.timeout)

    const checkpoint = (await workingCopy?.checkpoint(request)) ?? ''
    await workingCopy?.changedSince(request, { checkpoint, timeout: 60_000 })
    await workingCopy?.restore(request, { checkpoint, paths: ['README.md'], timeout: 60_000 })
    await workingCopy?.holdsCheckpoint(request, checkpoint)

    expect(sshTimeouts().slice(-4)).toEqual([310_000, 70_000, 70_000, 310_000])
  })
})
