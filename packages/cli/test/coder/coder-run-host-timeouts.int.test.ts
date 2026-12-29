import { chmodSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { DEFAULT_BRANCH_NAMING } from '@bernard/contracts/config/branch-naming'
import { FeatureName } from '@bernard/contracts/ids'
import { beforeEach, describe, expect, it, type TestContext, vi } from 'vitest'
import { coderRunHost } from '#cli/adapters/coder/run/host.ts'
import { coderRunShell } from '#cli/adapters/coder/run/shell.ts'
import { HolderUnknownError } from '#cli/processes/lock.ts'
import { exec } from '#cli/processes/process.ts'
import { RunnerError } from '#cli/records/records.ts'
import type { RunHost, RunSession } from '#cli/runners/run-host.ts'
import { coderEnv, fakeCoder, remoteOf, workspace } from '#cli-test/helpers/fakes/coder.ts'
import { written } from '#cli-test/helpers/runs/changes.ts'
import { killRunServer } from '#cli-test/helpers/runs/run-sessions.ts'

vi.mock('#cli/processes/process.ts', async (original) => {
  const module = await original<typeof import('#cli/processes/process.ts')>()
  return { ...module, exec: vi.fn(module.exec) }
})

beforeEach(() => {
  vi.mocked(exec).mockClear()
})

const FAKE_BERNARD = `#!/bin/bash
mkdir -p tmp/factory/locks
printf '{"pid":%s,"since":"2026-12-09T09:00:00.000Z"}' "$$" > tmp/factory/locks/invoices.lock
echo working
sleep 2
echo done
rm -f tmp/factory/locks/invoices.lock
exit 3
`

const invoices = FeatureName.parse('invoices')
const NAME = 'invoices-plan'
const CAP = 1000
const KILL_GRACE = 5000
const start = { args: ['run', 'invoices'], forwarded: {} }

const refusal = `workspace ${NAME}'s agent cannot be reached (coder ssh ${NAME} did not answer within 1 s): coder restart ${NAME} --yes, or coder delete ${NAME} --yes`

const sessionOf = (host: RunHost): RunSession => ({
  host,
  feature: invoices,
  log: 'tmp/factory/runs/invoices/progress.log',
  pid: 'tmp/factory/runs/invoices/run-session.pid',
  exit: 'tmp/factory/runs/invoices/run-session.exit',
  lock: 'tmp/factory/locks/invoices.lock',
  forwarding: 'tmp/factory/run-sessions',
})

async function onCoder({ onTestFinished }: Pick<TestContext, 'onTestFinished'>) {
  const dir = fakeCoder()
  const work = workspace(dir, { name: NAME })
  onTestFinished(() => {
    killRunServer(work)
    rmSync(dir, { recursive: true, force: true })
  })
  const bin = join(work, '.factory/node_modules/.bin')
  mkdirSync(bin, { recursive: true })
  writeFileSync(join(bin, 'bernard'), FAKE_BERNARD)
  chmodSync(join(bin, 'bernard'), 0o755)
  const host = await coderRunHost(
    { template: 'bernard', repo: remoteOf(dir), callTimeout: CAP },
    {
      purpose: 'start',
      root: dir,
      feature: invoices,
      naming: DEFAULT_BRANCH_NAMING,
      baseBranch: undefined,
      bernard: [],
      env: coderEnv(dir),
      say: () => {},
    },
  )
  return { dir, session: sessionOf(host) }
}

const hang = (dir: string, text = '') => writeFileSync(join(dir, 'hang'), text)

function sshPids(dir: string): number[] {
  return readFileSync(join(dir, 'ssh-pids'), 'utf8').trim().split('\n').map(Number)
}

function alive(pid: number): boolean {
  try {
    process.kill(pid, 0)
    return true
  } catch {
    return false
  }
}

async function refused(call: Promise<unknown>): Promise<{ error: unknown; elapsed: number }> {
  const since = Date.now()
  const error = await call.then(
    () => undefined,
    (thrown: unknown) => thrown,
  )
  return { error, elapsed: Date.now() - since }
}

function sshCalls() {
  return vi
    .mocked(exec)
    .mock.calls.flatMap(([command, options], index) =>
      command === 'coder' && options.args[0] === 'ssh'
        ? [{ options, result: vi.mocked(exec).mock.results[index] }]
        : [],
    )
}

describe('the calls of the Coder run host', () => {
  it('refuses the launch when no call to the workspace answers, naming the workspace and how to restart it, and leaves no coder ssh running', async (context) => {
    const { dir, session } = await onCoder(context)
    hang(dir)

    const { error, elapsed } = await refused(session.host.startRun(session, start))

    expect(error).toBeInstanceOf(RunnerError)
    expect(error).toEqual(new RunnerError(refusal))
    expect(elapsed).toBeGreaterThanOrEqual(CAP)
    expect(elapsed).toBeLessThan(CAP + KILL_GRACE)
    expect(sshPids(dir)).toHaveLength(1)
    expect(sshPids(dir).filter(alive)).toEqual([])
  })

  it('refuses the launch when the run session started but the workspace stops answering, and leaves no coder ssh running', async (context) => {
    const { dir, session } = await onCoder(context)
    hang(dir, `cat 'tmp/factory/locks/invoices.lock'`)

    const { error, elapsed } = await refused(session.host.startRun(session, start))

    expect(error).toBeInstanceOf(RunnerError)
    expect(error).toEqual(new RunnerError(refusal))
    expect(elapsed).toBeLessThan(CAP + KILL_GRACE + 2000)
    const startCall = sshCalls().find(({ options }) => options.stdin?.includes('new-session'))
    expect((await startCall?.result?.value)?.stdout).toMatch(/^started \d+\n$/)
    expect(sshPids(dir)).toHaveLength(1)
    expect(sshPids(dir).filter(alive)).toEqual([])
  })

  it('refuses to follow a run session when the workspace does not answer the probe', async (context) => {
    const { dir, session } = await onCoder(context)
    hang(dir)

    const { error } = await refused(session.host.attach(session, { write: () => {} }))

    expect(error).toBeInstanceOf(RunnerError)
    expect(error).toEqual(new RunnerError(refusal))
    expect(sshPids(dir).filter(alive)).toEqual([])
  })

  it('refuses to tell who drives a run session when the workspace does not answer', async (context) => {
    const { dir, session } = await onCoder(context)
    hang(dir)

    const { error } = await refused(session.host.driver(session))

    expect(error).toBeInstanceOf(HolderUnknownError)
    expect(error).toEqual(new HolderUnknownError(refusal))
  })

  it('refuses to stop a run session when the workspace does not answer', async (context) => {
    const { dir, session } = await onCoder(context)
    hang(dir)

    const { error } = await refused(session.host.stop(session))

    expect(error).toBeInstanceOf(HolderUnknownError)
    expect(error).toEqual(new HolderUnknownError(refusal))
  })

  it('keeps waiting for the end of a run session while the workspace does not answer, then returns its exit code', async (context) => {
    const { dir, session } = await onCoder(context)
    const started = await session.host.startRun(session, start)
    if (started.state !== 'driving') {
      throw new Error('the run session should be driving')
    }
    hang(dir, `cat 'tmp/factory/locks/invoices.lock'`)
    const ended = started.ended()
    await written(join(dir, 'ssh-pids'), (pids) => pids.split('\n').length > 2)
    rmSync(join(dir, 'hang'))

    expect(await ended).toBe(3)
    expect(sshPids(dir)).not.toHaveLength(0)
  })

  it('follows a run session that lasts longer than the cap until it ends, returning its exit code', async (context) => {
    const { session } = await onCoder(context)
    expect(await session.host.startRun(session, start)).toMatchObject({ state: 'driving' })
    const chunks: string[] = []

    const code = await session.host.attach(session, { write: (chunk) => chunks.push(chunk) })

    expect(code).toBe(3)
    expect(chunks.join('')).toBe('working\ndone\n')
  })
})

describe('the shell of the Coder run host', () => {
  it('caps a call at 60 s when nothing else is asked', async (context) => {
    const { dir } = await onCoder(context)
    const shell = coderRunShell({ env: coderEnv(dir), name: NAME })

    expect((await shell('echo answered')).stdout).toBe('answered\n')
    expect(sshCalls().at(-1)?.options.timeout).toBe(60_000)
  })

  it('keeps the timeout a caller gives over the cap', async (context) => {
    const { dir } = await onCoder(context)
    const shell = coderRunShell({ env: coderEnv(dir), name: NAME, callTimeout: CAP })

    expect((await shell('sleep 2; echo answered', { timeout: 10_000 })).stdout).toBe('answered\n')
    expect(sshCalls().at(-1)?.options.timeout).toBe(10_000)
  })

  it('sets no timeout on an uncapped call, and never hands the flag to coder ssh', async (context) => {
    const { dir } = await onCoder(context)
    const shell = coderRunShell({ env: coderEnv(dir), name: NAME, callTimeout: CAP })

    expect((await shell('sleep 2; echo answered', { uncapped: true })).stdout).toBe('answered\n')
    const { options } = sshCalls().at(-1) ?? {}
    expect(options).not.toHaveProperty('timeout')
    expect(options).not.toHaveProperty('uncapped')
  })
})
