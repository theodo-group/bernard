import { execFileSync, spawn } from 'node:child_process'
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { ActorId } from '@bernard/contracts/actor-id'
import { BranchName, StepId } from '@bernard/contracts/ids'
import { AttemptRef } from '@bernard/contracts/step/attempt-ref'
import { StepCrash } from '@bernard/orchestrator/ports'
import type { CommandRequest } from '@bernard/orchestrator/step/step'
import { id } from '@bernard/testing/ids'
import { anAttemptRef } from '@bernard/testing/step'
import { tempFolder } from '@bernard/testing/temp-folder'
import { describe, expect, it, type TestContext } from 'vitest'
import { exec } from '#cli/processes/process.ts'
import { footprint } from '#cli/runners/meter/footprint.ts'
import { machineUsage, measureScript } from '#cli/runners/meter/machine-usage.ts'
import type { Meter } from '#cli/runners/meter/meter.ts'
import { pssSmaps } from '#cli/runners/meter/pss-smaps.ts'
import { windowsPrivate } from '#cli/runners/meter/windows-private.ts'
import { quote, type Shell } from '#cli/runners/shell.ts'
import { supervisedAttempt } from '#cli/runners/supervised-attempt.ts'
import { killLeft, LONGER_THAN_A_TEST_MS } from '#cli-test/helpers/machine/processes.ts'
import { SUPERVISORS } from '#cli-test/helpers/machine/supervisors.ts'
import { driver, localRunner, project, step, worktree } from '#cli-test/helpers/projects/local-project.ts'
import { seen, written } from '#cli-test/helpers/runs/changes.ts'

const MB = 1024 * 1024
const ANSWER = '{"outcome":{"result":"passed","decisions":[]},"handoff":{"summary":"done"}}'
const PSS_SMAPS = { runner: 'local', platform: 'linux', method: 'pss-smaps' }

const HOLD = (mb: number) =>
  `const held = Buffer.alloc(${mb} * 1048576, 1); require('node:fs').writeFileSync('held.' + process.pid, ''); setInterval(() => {}, 1000)`

const holding = (mb: number) => `node -e ${quote(HOLD(mb))}`

const onceHeld = (count: number) =>
  `until [ "$(ls held.[0-9]* 2>/dev/null | wc -l)" -ge ${count} ]; do sleep 0.2; done\nsleep 4.5`

const shellIn =
  (where: string): Shell =>
  (script, options) =>
    exec('bash', { args: ['-s'], ...options, stdin: script, cwd: where })

const within = (value: number | undefined, expected: number) => {
  expect(value).toBeGreaterThan(expected * 0.75)
  expect(value).toBeLessThan(expected * 1.25)
}

const killingHeld = (where: string, onTestFinished: TestContext['onTestFinished']) =>
  onTestFinished(() => {
    const file = join(where, 'held.pids')
    for (const pid of existsSync(file) ? readFileSync(file, 'utf8').trim().split('\n') : []) {
      killLeft(Number(pid))
    }
  })

const answering = (script: string) => ({ ...driver, command: () => ['sh', '-c', `${script}\necho '${ANSWER}'`] })

const lint = (command: string, attempt = 1): CommandRequest => ({
  ref: new AttemptRef(ActorId.forTicket(id.FEATURE, id.FIRST_TICKET), { step: StepId.parse('lint'), attempt }),
  branch: BranchName.parse('ticket/invoices-01'),
  baseBranch: id.MAIN_BRANCH,
  timeout: LONGER_THAN_A_TEST_MS,
  command,
})

describe.runIf(process.platform === 'linux')('the machine usage of an attempt on Linux', () => {
  it('measures the peak of memory of the attempt’s children and of a process it detached', async ({
    onTestFinished,
  }) => {
    const root = project()
    killingHeld(worktree(root, id.FIRST_TICKET), onTestFinished)
    const { ready } = localRunner(root, {
      session: answering(
        [
          `for i in 1 2 3; do ${holding(100)} & echo $! >> held.pids; done`,
          `( setsid ${holding(100)} </dev/null >/dev/null 2>&1 & echo $! >> held.pids )`,
          onceHeld(4),
          'kill $(cat held.pids)',
        ].join('\n'),
      ),
    })
    const runner = await ready

    const ran = await runner.run(step())

    within(ran.session?.usage.peakMemoryBytes, 400 * MB)
    expect(ran.session?.usage.machine).toEqual(PSS_SMAPS)
  })

  it('does not count a process outside the attempt, though it holds the variable of another attempt', async ({
    onTestFinished,
  }) => {
    const root = project()
    const decoyFolder = tempFolder('bernard-decoy-')
    const decoy = spawn('node', ['-e', HOLD(300)], {
      cwd: decoyFolder,
      // biome-ignore lint/style/noProcessEnv: the decoy runs on the machine's PATH, as the attempt does
      env: { ...process.env, BERNARD_ATTEMPT: 'implement-1' },
      stdio: 'ignore',
    })
    onTestFinished(() => {
      decoy.kill('SIGKILL')
    })
    killingHeld(worktree(root, id.FIRST_TICKET), onTestFinished)
    await seen(decoyFolder, () => readdirSync(decoyFolder).some((file) => /^held\.\d+$/.test(file)))
    const runner = await localRunner(root, {
      session: answering(`${holding(100)} & echo $! >> held.pids\n${onceHeld(1)}\nkill $(cat held.pids)`),
    }).ready

    const ran = await runner.run(step())

    within(ran.session?.usage.peakMemoryBytes, 100 * MB)
  })

  it('keeps the peak an attempt reached before it was stopped, without a CPU time, in its crash', async ({
    onTestFinished,
  }) => {
    const root = project()
    const folder = join(worktree(root, id.FIRST_TICKET), 'tmp/factory/steps/implement-1')
    const { ready } = localRunner(root, {
      session: { ...driver, command: () => ['sh', '-c', `${holding(100)} & echo $! >> held.pids; wait`] },
    })
    const runner = await ready
    const blocked = new AbortController()

    const running = runner.run(step(), { signal: blocked.signal })
    onTestFinished(async () => {
      blocked.abort()
      await running.catch(() => undefined)
    })
    killingHeld(worktree(root, id.FIRST_TICKET), onTestFinished)
    await written(join(folder, 'usage.peak'), (peak) => Number(peak) > 100 * MB)
    blocked.abort()

    const crash = await running.catch((error: unknown) => error)
    expect(crash).toBeInstanceOf(StepCrash)
    expect(crash).toHaveProperty('message', expect.stringContaining('the session was stopped'))
    const usage = crash instanceof StepCrash ? crash.session?.usage : undefined
    within(usage?.peakMemoryBytes, 100 * MB)
    expect(usage?.machine).toEqual(PSS_SMAPS)
    expect(usage).not.toHaveProperty('cpuMs')
  })

  it('keeps the peak a command reached before it was stopped, in its crash', async ({ onTestFinished }) => {
    const root = project()
    const folder = join(worktree(root, id.FIRST_TICKET), 'tmp/factory/steps/lint-1')
    const runner = await localRunner(root).ready
    const blocked = new AbortController()

    const running = runner.run(lint(`${holding(100)} & echo $! >> held.pids; wait`), { signal: blocked.signal })
    onTestFinished(async () => {
      blocked.abort()
      await running.catch(() => undefined)
    })
    killingHeld(worktree(root, id.FIRST_TICKET), onTestFinished)
    await written(join(folder, 'usage.peak'), (peak) => Number(peak) > 100 * MB)
    blocked.abort()

    const crash = await running.catch((error: unknown) => error)
    expect(crash).toBeInstanceOf(StepCrash)
    expect(crash).toHaveProperty('message', expect.stringContaining('the session was stopped'))
    const usage = crash instanceof StepCrash ? crash.session?.usage : undefined
    within(usage?.peakMemoryBytes, 100 * MB)
    expect(usage?.machine).toEqual(PSS_SMAPS)
  })

  it('keeps the peak a command reached, in its crash on exit 127, after its usage was read', async ({
    onTestFinished,
  }) => {
    const root = project()
    killingHeld(worktree(root, id.FIRST_TICKET), onTestFinished)
    const runner = await localRunner(root).ready

    const crash = await runner
      .run(lint(`${holding(100)} & echo $! >> held.pids\n${onceHeld(1)}\nkill $(cat held.pids); exit 127`))
      .catch((error: unknown) => error)

    expect(crash).toBeInstanceOf(StepCrash)
    const usage = crash instanceof StepCrash ? crash.session?.usage : undefined
    within(usage?.peakMemoryBytes, 100 * MB)
    expect(usage?.machine).toEqual(PSS_SMAPS)
    expect(usage).toHaveProperty('cpuMs', expect.any(Number))
  })

  it('carries on step.end the machine usage of the session it returns, on a pass as on a crash', async () => {
    const root = project()
    const { ready, events } = localRunner(root)
    const runner = await ready

    const passed = await runner.run(lint('sleep 2.5'))
    const crash = await runner.run(lint('sleep 2.5; exit 127', 2)).catch((error: unknown) => error)

    const ends = events.flatMap((event) => (event.type === 'step.end' ? [event.usage] : []))
    expect(passed.session?.usage.machine).toEqual(PSS_SMAPS)
    expect(crash).toBeInstanceOf(StepCrash)
    const crashed = crash instanceof StepCrash ? crash.session?.usage : undefined
    expect(crashed?.machine).toEqual(PSS_SMAPS)
    expect(ends).toEqual([passed.session?.usage, crashed])
  })

  it('measures the CPU time of a command’s CPU-bound child, as the child counts it', async () => {
    const root = project()
    const runner = await localRunner(root).ready
    const busy = [
      'let sum = 0',
      'for (let i = 0; i < 400_000_000; i++) sum += i % 7',
      'const { user, system } = process.cpuUsage()',
      "require('node:fs').writeFileSync('cpu.real', String(Math.round((user + system) / 1000)))",
    ].join('; ')

    const ran = await runner.run(lint(`node -e ${quote(busy)}`))

    const real = Number(readFileSync(join(worktree(root, id.FIRST_TICKET), 'cpu.real'), 'utf8'))
    expect(real).toBeGreaterThan(200)
    expect(ran.session?.usage.cpuMs).toBeGreaterThanOrEqual(real - 20)
    expect(ran.session?.usage.cpuMs).toBeLessThan(real * 1.25 + 150)
    expect(ran.session?.usage.machine).toEqual(PSS_SMAPS)
  })
})

describe('an attempt whose meter cannot measure', () => {
  const ended = async (meters: readonly Meter[]) => {
    const root = project()
    const attempt = supervisedAttempt(shellIn(root), {
      scratch: 'tmp/factory',
      ref: anAttemptRef({ step: StepId.parse('lint') }),
      supervisor: SUPERVISORS.none,
      supervisors: Object.values(SUPERVISORS),
      meters,
    })
    await attempt.start({ exports: {}, command: 'echo out; sleep 2.5; echo err >&2; exit 3', merged: false })
    const chunks: Buffer[] = []
    const followed = await attempt.follow({ pollMs: 50, maxSilence: 20_000, onChunk: (chunk) => chunks.push(chunk) })
    const measured = await shellIn(root)(measureScript(attempt.folder), {})
    return { followed, output: Buffer.concat(chunks).toString('utf8'), usage: machineUsage(measured.stdout, 'local') }
  }

  it('ends with its exit code, output and error output, and no figure, when no meter’s probe holds', async () => {
    const { followed, output, usage } = await ended([{ ...pssSmaps, probe: 'false' }])

    expect(followed).toEqual({ end: 'ended', exit: 3, stderr: 'err\n' })
    expect(output).toBe('out\n')
    expect(usage).toEqual({})
  })

  it('ends with its exit code and output, and no figure, when there is no meter', async () => {
    const { followed, output, usage } = await ended([])

    expect(followed).toEqual({ end: 'ended', exit: 3, stderr: 'err\n' })
    expect(output).toBe('out\n')
    expect(usage).toEqual({})
  })

  it.each([
    ['a tool its reading needs is missing', 'no-such-meter-tool --sum'],
    ['its reading fails', 'echo "reading failed" >&2; echo 12abc; exit 2'],
    ['its reading finds no process', 'echo 0'],
  ])('ends with its exit code and output, and no peak of memory, never 0, when %s', async (_, reading) => {
    const { followed, output, usage } = await ended([{ ...pssSmaps, probe: 'true', reading }])

    expect(followed).toEqual({ end: 'ended', exit: 3, stderr: 'err\n' })
    expect(output).toBe('out\n')
    expect(usage).not.toHaveProperty('peakMemoryBytes')
    expect(usage).toEqual({ cpuMs: expect.any(Number), machine: PSS_SMAPS })
  })
})

describe('the outputs a meter reads', () => {
  const readingVariables = 'root=100 skip=200 tag=implement-1-100'

  const readWith = (meter: Meter, tools: Record<string, string>) => {
    const bin = tempFolder('bernard-meter-')
    for (const [name, script] of Object.entries(tools)) {
      writeFileSync(join(bin, name), `#!/bin/sh\n${script}\n`, { mode: 0o755 })
    }
    return execFileSync('bash', ['-c', `${readingVariables}\n${meter.reading}`], {
      // biome-ignore lint/style/noProcessEnv: the reading finds the faked tools first, then the machine's
      env: { ...process.env, PATH: `${bin}:${process.env.PATH}` },
      encoding: 'utf8',
    }).trim()
  }

  it('sums the footprint peak of the attempt’s processes on macOS, or their footprint where footprint gives no peak', () => {
    const outputs = Object.entries(FOOTPRINTS).map(([pid, output]) => `${pid}) cat <<'EOF'\n${output}EOF\n;;`)

    const total = readWith(footprint, {
      ps: [
        'case "$*" in',
        `  *-E*) printf '%s\\n' '81250 claude -p TERM=xterm BERNARD_ATTEMPT=implement-1-100' '81260 node BERNARD_ATTEMPT=implement-1-1000' ;;`,
        "  *) printf '%s\\n' '100 1' '81234 100' '81240 81234' '200 100' '201 200' '81260 1' ;;",
        'esac',
      ].join('\n'),
      footprint: ['case "$1" in', ...outputs, 'esac'].join('\n'),
    })

    expect(total).toBe(String(222 * MB + 1792 * 1024 + 1.5 * 1024 * MB))
  })

  it('sums the private bytes of the launch script’s descendants on Windows, but the meter’s own and the rest', () => {
    const total = readWith(windowsPrivate, {
      cat: 'case "$1" in /proc/100/winpid) echo 4100 ;; /proc/200/winpid) echo 4200 ;; *) exec /bin/cat "$@" ;; esac',
      'powershell.exe': `printf '%s\\r\\n' ${WINDOWS_PROCESSES.map((row) => `'${row}'`).join(' ')}`,
    })

    expect(total).toBe(String(104_857_600 + 52_428_800 + 2_097_152))
  })
})

const FOOTPRINTS: Record<string, string> = {
  81234: `======================================================================
node [81234]: 64-bit    Footprint: 155 MB (16384 bytes per page)
======================================================================

  Dirty      Clean  Reclaimable    Regions    Category
    ---        ---          ---        ---    ---
   91 MB        0 B       592 KB        298    MALLOC_SMALL
   64 MB        0 B         0 B         12    MALLOC_LARGE
    ---        ---          ---        ---    ---
  155 MB      21 MB      1792 KB       2042    TOTAL

Auxiliary data:
    phys_footprint_peak: 222 MB
    phys_footprint: 155 MB
`,
  81240: `======================================================================
sh [81240]: 64-bit    Footprint: 1792 KB (16384 bytes per page)
======================================================================

  Dirty      Clean  Reclaimable    Regions    Category
    ---        ---          ---        ---    ---
 1792 KB        0 B         0 B         41    TOTAL
`,
  81250: `======================================================================
claude [81250]: 64-bit    Footprint: 1.2 GB (16384 bytes per page)
======================================================================

  Dirty      Clean  Reclaimable    Regions    Category
    ---        ---          ---        ---    ---
  1.2 GB      40 MB        2 MB        911    TOTAL

Auxiliary data:
    phys_footprint_peak: 1.5 GB
    phys_footprint: 1.2 GB
`,
  201: `======================================================================
sh [201]: 64-bit    Footprint: 900 MB (16384 bytes per page)
======================================================================
`,
  81260: `======================================================================
node [81260]: 64-bit    Footprint: 900 MB (16384 bytes per page)
======================================================================
`,
}

const WINDOWS_PROCESSES = [
  '4 0 61440',
  '4000 4 8388608',
  '4100 4000 3145728',
  '4200 4100 4194304',
  '4210 4200 1048576',
  '4300 4100 104857600',
  '4310 4300 52428800',
  '4320 4310 2097152',
  '4400 4000 734003200',
  '9000 9001 1024',
  '9001 9000 2048',
]
