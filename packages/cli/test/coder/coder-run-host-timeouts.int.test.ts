import { chmodSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { DEFAULT_BRANCH_NAMING } from '@bernard/contracts/config/branch-naming'
import { FeatureName } from '@bernard/contracts/ids'
import { tempFolder } from '@bernard/testing/temp-folder'
import { waiting } from '@bernard/testing/waits'
import { afterEach, beforeEach, describe, expect, it, type TestContext, vi } from 'vitest'
import { coderRunHost } from '#cli/adapters/coder/run/host.ts'
import { coderRunShell } from '#cli/adapters/coder/run/shell.ts'
import { HolderUnknownError } from '#cli/processes/lock.ts'
import { type Exec, exec } from '#cli/processes/process.ts'
import { RunnerError } from '#cli/records/records.ts'
import type { RunHost, RunSession } from '#cli/runners/run-host.ts'
import { coderEnv, fakeCoder, remoteOf, workspace } from '#cli-test/helpers/fakes/coder.ts'
import { alive, killLeft } from '#cli-test/helpers/machine/processes.ts'
import { written } from '#cli-test/helpers/runs/changes.ts'
import { killRunServer } from '#cli-test/helpers/runs/run-sessions.ts'

vi.mock('#cli/processes/process.ts', async (original) => {
  const module = await original<typeof import('#cli/processes/process.ts')>()
  return { ...module, exec: vi.fn(module.exec) }
})

beforeEach(() => {
  vi.mocked(exec).mockClear()
})
afterEach(() => {
  vi.useRealTimers()
})

const FAKE_BERNARD = `#!/bin/bash
mkdir -p tmp/factory/locks
printf '{"pid":%s,"since":"2026-12-09T09:00:00.000Z"}' "$$" > tmp/factory/locks/invoices.lock
echo working
until [ -e finish ]; do sleep 0.1; done
echo done
rm -f tmp/factory/locks/invoices.lock
exit 3
`

const invoices = FeatureName.parse('invoices')
const NAME = 'invoices-plan'
// WARNING: not the default cap, so that a cap the host does not pass on shows.
const CAP = 30_000
const start = { args: ['run', 'invoices'], forwarded: {} }

const refusal = `workspace ${NAME}'s agent cannot be reached (coder ssh ${NAME} did not answer within 30 s): coder restart ${NAME} --yes, or coder delete ${NAME} --yes`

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
    sshPids(dir).forEach(killLeft)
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
  return { dir, session: sessionOf(host), finish: () => writeFileSync(join(work, 'finish'), '') }
}

const hang = (dir: string, text = '') => writeFileSync(join(dir, 'hang'), text)

function sshPids(dir: string): number[] {
  const file = join(dir, 'ssh-pids')
  return existsSync(file) ? readFileSync(file, 'utf8').trim().split('\n').map(Number) : []
}

// WARNING: the caps run on a clock that stands still until the test moves it, so that a call that answers has all the time it needs, on any machine.
const stopClock = () => vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })

const hungCalls = (dir: string, count: number) =>
  written(join(dir, 'ssh-pids'), (pids) => pids.split('\n').length > count)

async function refused(dir: string, call: () => Promise<unknown>): Promise<unknown> {
  stopClock()
  const outcome = call().then(
    () => undefined,
    (thrown: unknown) => thrown,
  )
  await hungCalls(dir, 1)
  expect(sshCalls().at(-1)?.options.timeout).toBe(CAP)
  vi.advanceTimersByTime(CAP)
  return outcome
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

    const error = await refused(dir, () => session.host.startRun(session, start))

    expect(error).toBeInstanceOf(RunnerError)
    expect(error).toEqual(new RunnerError(refusal))
    expect(sshPids(dir)).toHaveLength(1)
    expect(sshPids(dir).filter(alive)).toEqual([])
  })

  it('refuses the launch when the run session started but the workspace stops answering, and leaves no coder ssh running', async (context) => {
    const { dir, session } = await onCoder(context)
    hang(dir, `cat 'tmp/factory/locks/invoices.lock'`)

    const error = await refused(dir, () => session.host.startRun(session, start))

    expect(error).toBeInstanceOf(RunnerError)
    expect(error).toEqual(new RunnerError(refusal))
    const startCall = sshCalls().find(({ options }) => options.stdin?.includes('new-session'))
    expect((await startCall?.result?.value)?.stdout).toMatch(/^started \d+\n$/)
    expect(sshPids(dir)).toHaveLength(1)
    expect(sshPids(dir).filter(alive)).toEqual([])
  })

  it('refuses to follow a run session when the workspace does not answer the probe', async (context) => {
    const { dir, session } = await onCoder(context)
    hang(dir)

    const error = await refused(dir, () => session.host.attach(session, { write: () => {} }))

    expect(error).toBeInstanceOf(RunnerError)
    expect(error).toEqual(new RunnerError(refusal))
    expect(sshPids(dir).filter(alive)).toEqual([])
  })

  it('refuses to tell who drives a run session when the workspace does not answer', async (context) => {
    const { dir, session } = await onCoder(context)
    hang(dir)

    const error = await refused(dir, () => session.host.driver(session))

    expect(error).toBeInstanceOf(HolderUnknownError)
    expect(error).toEqual(new HolderUnknownError(refusal))
  })

  it('refuses to stop a run session when the workspace does not answer', async (context) => {
    const { dir, session } = await onCoder(context)
    hang(dir)

    const error = await refused(dir, () => session.host.stop(session))

    expect(error).toBeInstanceOf(HolderUnknownError)
    expect(error).toEqual(new HolderUnknownError(refusal))
  })

  it('keeps waiting for the end of a run session while the workspace does not answer, then returns its exit code', async (context) => {
    const { dir, session, finish } = await onCoder(context)
    const started = await session.host.startRun(session, start)
    if (started.state !== 'driving') {
      throw new Error('the run session should be driving')
    }
    hang(dir, `cat 'tmp/factory/locks/invoices.lock'`)
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'], shouldAdvanceTime: true })
    const ended = started.ended()
    await hungCalls(dir, 1)
    vi.advanceTimersByTime(CAP)
    await hungCalls(dir, 2)
    rmSync(join(dir, 'hang'))
    vi.advanceTimersByTime(CAP)
    finish()

    expect(await ended).toBe(3)
    expect(sshPids(dir)).not.toHaveLength(0)
  })

  it('follows a run session that lasts longer than the cap until it ends, returning its exit code', async (context) => {
    const { session, finish } = await onCoder(context)
    expect(await session.host.startRun(session, start)).toMatchObject({ state: 'driving' })
    const chunks: string[] = []
    const following = Promise.withResolvers<void>()

    stopClock()
    const code = session.host.attach(session, {
      write: (chunk) => {
        chunks.push(chunk)
        following.resolve()
      },
    })
    await waiting(
      () => 'the first output of the run session',
      () => following.promise,
    )
    vi.advanceTimersByTime(10 * CAP)
    finish()

    expect(await code).toBe(3)
    expect(chunks.join('')).toBe('working\ndone\n')
  })
})

describe('the shell of the Coder run host', () => {
  async function answeredAfter(ms: number, ask: (script: string, onOutput: () => void) => Promise<Exec>) {
    const go = join(tempFolder('factory-coder-go-'), 'go')
    const asked = Promise.withResolvers<void>()
    stopClock()
    const answer = ask(`echo asked; until [ -e '${go}' ]; do sleep 0.1; done; echo answered`, asked.resolve)
    await waiting(
      () => 'the call to reach the workspace',
      () => asked.promise,
    )
    vi.advanceTimersByTime(ms)
    writeFileSync(go, '')
    return answer
  }

  it('caps a call at 60 s when nothing else is asked', async (context) => {
    const { dir } = await onCoder(context)
    const shell = coderRunShell({ env: coderEnv(dir), name: NAME })

    expect((await shell('echo answered')).stdout).toBe('answered\n')
    expect(sshCalls().at(-1)?.options.timeout).toBe(60_000)
  })

  it('keeps the timeout a caller gives over the cap', async (context) => {
    const { dir } = await onCoder(context)
    const shell = coderRunShell({ env: coderEnv(dir), name: NAME, callTimeout: CAP })

    expect((await answeredAfter(CAP, (script, onOutput) => shell(script, { timeout: 2 * CAP, onOutput }))).stdout).toBe(
      'asked\nanswered\n',
    )
    expect(sshCalls().at(-1)?.options.timeout).toBe(2 * CAP)
  })

  it('sets no timeout on an uncapped call, and never hands the flag to coder ssh', async (context) => {
    const { dir } = await onCoder(context)
    const shell = coderRunShell({ env: coderEnv(dir), name: NAME, callTimeout: CAP })

    expect(
      (await answeredAfter(10 * CAP, (script, onOutput) => shell(script, { uncapped: true, onOutput }))).stdout,
    ).toBe('asked\nanswered\n')
    const { options } = sshCalls().at(-1) ?? {}
    expect(options).not.toHaveProperty('timeout')
    expect(options).not.toHaveProperty('uncapped')
  })
})
