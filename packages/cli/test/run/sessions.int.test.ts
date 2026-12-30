import { type ChildProcessByStdio, execFileSync, spawn } from 'node:child_process'
import { once } from 'node:events'
import { chmodSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, utimesSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { Readable, Writable } from 'node:stream'
import { FeatureName } from '@bernard/contracts/ids'
import { tempFolder } from '@bernard/testing/temp-folder'
import { waiting } from '@bernard/testing/waits'
import { describe, expect, it, type TestContext, vi } from 'vitest'
import { processRunHost } from '#cli/adapters/local/process-run-host.ts'
import { loadConfig } from '#cli/config.ts'
import { FeatureHeldError, HolderUnknownError } from '#cli/processes/lock.ts'
import { RunnerError } from '#cli/records/records.ts'
import { attach, runSessionOf, startRunSession } from '#cli/run/session.ts'
import type { RunSession } from '#cli/runners/run-host.ts'
import { tmuxRunHost } from '#cli/runners/tmux-run-host.ts'
import { testEnv, tmuxDir } from '#cli-test/helpers/machine/test-env.ts'
import { cliProject } from '#cli-test/helpers/projects/cli-project.ts'
import { checkoutHost, checkoutShellHost, killRunServer, runServerOf } from '#cli-test/helpers/runs/run-sessions.ts'

// The process a run session starts, played by a script: it takes the feature's lock unless told not to, writes its
// lines, prints the variable FAKE_ECHO names, waits while the file hold exists, then lets the lock go.
const FAKE_BERNARD = `#!/bin/bash
feature=$2
lock="tmp/factory/locks/$feature.lock"
if [ "\${FAKE_LOCK:-1}" = 1 ]; then
  mkdir -p tmp/factory/locks
  printf '{"pid":%s,"since":"%s"}' "$$" "\${FAKE_SINCE:-2026-11-24T09:00:00.000Z}" > "$lock"
fi
for line in \${FAKE_LINES:-}; do echo "$line"; sleep "\${FAKE_PAUSE:-0.1}"; done
if [ -n "\${FAKE_ECHO:-}" ]; then echo "$FAKE_ECHO=\${!FAKE_ECHO:-}"; fi
while [ -e hold ]; do sleep 0.1; done
rm -f "$lock"
exit "\${FAKE_CODE:-0}"
`

const invoices = FeatureName.parse('invoices')

type Kind = 'tmux' | 'process'

async function session(
  { onTestFinished }: Pick<TestContext, 'onTestFinished'>,
  { kind = 'tmux', env = {}, onBin = false }: { kind?: Kind; env?: Record<string, string>; onBin?: boolean } = {},
): Promise<{ root: string; session: RunSession }> {
  const root = tempFolder('run-session-')
  onTestFinished(() => {
    killRunServer(root)
    rmSync(root, { recursive: true, force: true })
  })
  mkdirSync(join(root, '.factory'))
  writeFileSync(
    join(root, '.factory/factory.config.ts'),
    `export default { harness: 'claude-code', project: { name: 'Acme' }, adapters: { forge: { type: 'github' } } }\n`,
  )
  const bin = '.factory/node_modules/.bin'
  mkdirSync(join(root, bin), { recursive: true })
  const bernard = onBin ? join(root, bin, 'bernard') : join(root, 'fake-bernard')
  writeFileSync(bernard, FAKE_BERNARD)
  chmodSync(bernard, 0o755)
  const settings = { bernard: onBin ? ['bernard'] : [bernard], env: { ...testEnv(), HOME: root, ...env } }
  const host =
    kind === 'tmux'
      ? checkoutHost(root, { ...settings, bin: onBin ? [bin] : [] })
      : processRunHost({ root, ...settings })
  return { root, session: runSessionOf(await loadConfig(join(root, '.factory')), { root, host, feature: invoices }) }
}

function hold(root: string): () => void {
  writeFileSync(join(root, 'hold'), '')
  return () => rmSync(join(root, 'hold'), { force: true })
}

function hasSession(root: string, name: string): boolean {
  try {
    execFileSync(join(tmuxDir, 'tmux'), ['-L', runServerOf(root), 'has-session', '-t', `=${name}`], {
      stdio: 'ignore',
    })
    return true
  } catch {
    return false
  }
}

function serverPid(root: string): string {
  return execFileSync(join(tmuxDir, 'tmux'), ['-L', runServerOf(root), 'display-message', '-p', '#{pid}'], {
    encoding: 'utf8',
  }).trim()
}

function withTmux(root: string, { run, tmux }: { run: RunSession; tmux: string }): RunSession {
  const shell = checkoutShellHost(root, {
    bernard: [join(root, 'fake-bernard')],
    env: { ...testEnv(), HOME: root },
  })
  return {
    ...run,
    host: tmuxRunHost({
      ...shell,
      shell: (script, options) => shell.shell(`tmux() { ${tmux}\ncommand tmux "$@"; }\n${script}`, options),
    }),
  }
}

const start = { args: ['run', 'invoices'], forwarded: {} }

type Bystander = ChildProcessByStdio<Writable, Readable, null> & { pid: number }

function bystander({ onTestFinished }: Pick<TestContext, 'onTestFinished'>): Bystander {
  const child = spawn('cat', { stdio: ['pipe', 'pipe', 'ignore'] })
  onTestFinished(() => {
    child.kill('SIGKILL')
  })
  if (child.pid === undefined) {
    throw new Error('cat did not start')
  }
  return Object.assign(child, { pid: child.pid })
}

// The bystander answers after any signal already sent to it, which would have ended it.
async function signalled(child: Bystander): Promise<NodeJS.Signals | null> {
  if (child.signalCode !== null) {
    return child.signalCode
  }
  child.stdin.on('error', () => {})
  const answered = Promise.race([once(child.stdout, 'data'), once(child, 'exit')])
  child.stdin.write('still there?\n')
  await waiting(
    () => 'the bystander to answer or end',
    () => answered,
  )
  return child.signalCode
}

const KINDS: { kind: Kind; within: (root: string) => string }[] = [
  { kind: 'tmux', within: (root) => `run session run-invoices of the checkout ${root}` },
  { kind: 'process', within: (root) => `the checkout ${root}` },
]

describe.concurrent.each(KINDS)('a run started in its run session, kept by $kind', ({ kind, within }) => {
  it('drives the feature from the working copy, its process holding the lock until it ends', async (context) => {
    const { root, session: run } = await session(context, { kind })
    const release = hold(root)

    const started = await startRunSession(run, start)

    expect(started).toEqual({ state: 'driving', pid: expect.any(Number), ended: expect.any(Function) })
    const lock = JSON.parse(readFileSync(join(root, 'tmp/factory/locks/invoices.lock'), 'utf8'))
    expect(lock.pid).toBe(started.state === 'driving' ? started.pid : undefined)
    release()
    expect(await (started.state === 'driving' ? started.ended() : undefined)).toBe(0)
  })

  it('refuses a second run while the run session drives the feature, naming its process', async (context) => {
    const { root, session: run } = await session(context, { kind })
    const release = hold(root)
    context.onTestFinished(release)
    const started = await startRunSession(run, start)
    const pid = started.state === 'driving' ? started.pid : undefined

    await expect(startRunSession(run, { args: ['resume', 'invoices'], forwarded: {} })).rejects.toThrow(
      new FeatureHeldError(
        `feature invoices is driven by process ${pid} in ${within(root)}: \`bernard attach invoices\` follows it, answer it from \`bernard status\` once it stalls`,
      ),
    )
  })

  it('names the process its run session drives the feature from, and none once the run ended', async (context) => {
    const since = new Date().toISOString()
    const { root, session: run } = await session(context, { kind, env: { FAKE_SINCE: since } })
    const release = hold(root)
    context.onTestFinished(release)
    const started = await startRunSession(run, start)

    expect(await run.host.driver(run)).toEqual({ pid: started.state === 'driving' ? started.pid : undefined, since })
    release()
    await (started.state === 'driving' ? started.ended() : undefined)
    expect(await run.host.driver(run)).toBeUndefined()
  })

  it('reports a run that ends at once with its output and its exit code', async (context) => {
    const { session: run } = await session(context, {
      kind,
      env: { FAKE_LOCK: '0', FAKE_LINES: '✗-refused', FAKE_CODE: '3' },
    })

    expect(await startRunSession(run, start)).toEqual({ state: 'exited', code: 3, log: '✗-refused\n' })
  })

  it("hands a forwarded variable to the run over the working copy's own", async (context) => {
    const { session: run } = await session(context, {
      kind,
      env: { FAKE_LOCK: '0', FAKE_ECHO: 'TOKEN', TOKEN: 'the copy' },
    })

    const started = await startRunSession(run, { ...start, forwarded: { TOKEN: "it's forwarded" } })

    expect(started).toEqual({ state: 'exited', code: 0, log: "TOKEN=it's forwarded\n" })
  })

  it('starts again a feature whose run session ended, from an empty output', async (context) => {
    const { session: run } = await session(context, { kind, env: { FAKE_LOCK: '0', FAKE_LINES: 'first' } })
    await startRunSession(run, start)

    expect(await startRunSession(run, start)).toEqual({ state: 'exited', code: 0, log: 'first\n' })
  })

  it("prints the session's output from its start and follows it until its process ends, with its exit code", async (context) => {
    const lines = ['first', 'second', 'third', 'fourth']
    const { root, session: run } = await session(context, {
      kind,
      env: { FAKE_LINES: lines.join(' '), FAKE_PAUSE: '0.3' },
    })
    const release = hold(root)
    await startRunSession(run, start)
    release()
    let printed = ''

    const code = await attach(run, { write: (chunk) => (printed += chunk) })

    expect(printed).toBe(lines.map((line) => `${line}\n`).join(''))
    expect(code).toBe(0)
  })

  it("prints the whole output of a session whose process stalled the run, with that process's exit code", async (context) => {
    const { session: run } = await session(context, {
      kind,
      env: { FAKE_LOCK: '0', FAKE_LINES: 'stalled', FAKE_CODE: '1' },
    })
    await startRunSession(run, start)
    let printed = ''

    expect(await attach(run, { write: (chunk) => (printed += chunk) })).toBe(1)
    expect(printed).toBe('stalled\n')
  })

  it('refuses to attach to a feature that has no run session, naming the command that starts one', async (context) => {
    const { root, session: run } = await session(context, { kind })

    await expect(attach(run, { write: () => undefined })).rejects.toThrow(
      `feature invoices has no run session in the checkout ${root}: \`bernard run invoices\` starts one`,
    )
    expect(existsSync(join(root, 'tmp'))).toBe(false)
  })
})

// Preloaded in the wrapper: a machine too loaded to write a file at once, either before it creates it or, as a plain
// write empties its file first, before it fills it.
const SLOW_WRITES = `const fs = require('node:fs')
const write = fs.writeFileSync
const pause = () => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 2500)
fs.writeFileSync = (file, text) => {
  if (process.env.SLOW_WRITES === 'once emptied') write(file, '')
  pause()
  write(file, text)
}
`

function slowWrites(
  { onTestFinished }: Pick<TestContext, 'onTestFinished'>,
  when: 'before they start' | 'once emptied',
): Record<string, string> {
  const folder = tempFolder('slow-writes-')
  onTestFinished(() => rmSync(folder, { recursive: true, force: true }))
  const preload = join(folder, 'slow-writes.cjs')
  writeFileSync(preload, SLOW_WRITES)
  return { NODE_OPTIONS: `--require ${preload}`, SLOW_WRITES: when }
}

describe.concurrent('a run session kept by its own wrapper, on a loaded machine', () => {
  it('never takes the exit code it is still writing for a success', async (context) => {
    const env = { FAKE_LOCK: '0', FAKE_CODE: '3', ...slowWrites(context, 'once emptied') }
    const { session: run } = await session(context, { kind: 'process', env })

    expect(await startRunSession(run, start)).toEqual({ state: 'exited', code: 3, log: '' })
  })

  it('waits for the exit code of a run that ended as long as its wrapper is there to write it', async (context) => {
    const env = slowWrites(context, 'before they start')
    const { root, session: run } = await session(context, { kind: 'process', env })
    const release = hold(root)
    const started = await startRunSession(run, start)
    release()

    expect(
      await Promise.all([started.state === 'driving' && started.ended(), attach(run, { write: () => {} })]),
    ).toEqual([0, 0])
  })

  it('answers 1 for a run whose wrapper was killed before it wrote an exit code', async (context) => {
    const { root, session: run } = await session(context, { kind: 'process' })
    const release = hold(root)
    context.onTestFinished(release)
    const started = await startRunSession(run, start)
    if (started.state !== 'driving') {
      throw new Error(`the run session did not drive the feature: ${started.state}`)
    }
    const wrapper = Number(execFileSync('ps', ['-o', 'ppid=', '-p', String(started.pid)], { encoding: 'utf8' }))
    expect(wrapper).toBeGreaterThan(1)

    process.kill(wrapper, 'SIGKILL')
    release()

    expect(await started.ended()).toBe(1)
  })

  it('answers a run still starting at the limit with its own pid, claiming no exit, and refuses a second one', async (context) => {
    const env = { FAKE_LOCK: '0', ...slowWrites(context, 'before they start') }
    const { root, session: run } = await session(context, { kind: 'process', env })
    const release = hold(root)
    context.onTestFinished(release)

    const started = await startRunSession(run, { ...start, timeoutMs: 1 })

    const pid = Number(readFileSync(join(root, run.pid), 'utf8'))
    expect(started).toEqual({ state: 'starting', pid, ended: expect.any(Function) })
    await expect(startRunSession(run, start)).rejects.toThrow(FeatureHeldError)
    release()
    expect(await (started.state === 'starting' ? started.ended() : undefined)).toBe(0)
  })
})

describe('a run session kept by its own wrapper, whose pids may be reused', () => {
  it('waits on no process that took the pids of a run ended with no exit code, and refuses no start for it', async (context) => {
    const { root, session: run } = await session(context, { kind: 'process', env: { FAKE_LOCK: '0' } })
    mkdirSync(join(root, run.pid, '..'), { recursive: true })
    writeFileSync(join(root, run.log), 'cut short\n')
    const before = new Date(Date.now() - 3_600_000)
    for (const file of [run.pid, join(run.pid, '..', 'run-session.wrapper.pid')]) {
      writeFileSync(join(root, file), String(bystander(context).pid))
      utimesSync(join(root, file), before, before)
    }

    expect(await attach(run, { write: () => {} })).toBe(1)
    expect(await startRunSession(run, start)).toEqual({ state: 'exited', code: 0, log: '' })
  })

  it.for([
    { ps: 'slow to answer', script: 'out=$(/bin/ps "$@") || exit 1; sleep 3; echo "$out"' },
    { ps: 'failing', script: 'exit 1' },
  ])('follows a live run to its end while `ps` is $ps', async ({ script }, context) => {
    const { root, session: run } = await session(context, { kind: 'process' })
    const release = hold(root)
    context.onTestFinished(release)
    const started = await startRunSession(run, start)
    const bin = join(root, 'ps-bin')
    mkdirSync(bin)
    // The run ends 10 s after `ps` is first asked, past the time a wrong answer takes to declare it dead.
    const ending = `[ -e '${bin}/asked' ] || { touch '${bin}/asked'; (sleep 10; rm -f '${root}/hold') >/dev/null 2>&1 & }`
    writeFileSync(join(bin, 'ps'), `#!/bin/sh\n${ending}\n${script}\n`, { mode: 0o755 })
    vi.stubEnv('PATH', `${bin}:${testEnv().PATH}`)
    context.onTestFinished(() => void vi.unstubAllEnvs())

    expect(await (started.state === 'driving' ? started.ended() : undefined)).toBe(0)
    expect(existsSync(join(bin, 'asked'))).toBe(true)
  })
})

describe.concurrent('a run session kept by tmux', () => {
  it('runs in the tmux session run-<feature>', async (context) => {
    const { root, session: run } = await session(context)
    const release = hold(root)
    context.onTestFinished(release)

    await startRunSession(run, start)

    expect(hasSession(root, 'run-invoices')).toBe(true)
  })

  it('stops the process of a live run session, returning the holder of its lock', async (context) => {
    const since = new Date().toISOString()
    const { root, session: run } = await session(context, { env: { FAKE_SINCE: since } })
    context.onTestFinished(hold(root))
    const started = await startRunSession(run, start)
    if (started.state !== 'driving') {
      throw new Error(`the run session did not drive the feature: ${started.state}`)
    }

    expect(await run.host.stop(run)).toEqual({ pid: started.pid, since })
    expect(await started.ended()).toBe(143)
    expect(await run.host.driver(run)).toBeUndefined()
  })

  it('signals nothing, and returns no holder, when the run session ended', async (context) => {
    const { root, session: run } = await session(context)
    const release = hold(root)
    const started = await startRunSession(run, start)
    release()
    await (started.state === 'driving' ? started.ended() : undefined)
    const other = bystander(context)
    writeFileSync(join(root, run.pid), `${other.pid}\n`)
    writeFileSync(join(root, run.lock), JSON.stringify({ pid: other.pid, since: new Date().toISOString() }))

    expect(await run.host.stop(run)).toBeUndefined()
    expect(await signalled(other)).toBeNull()
  })

  it("signals nothing, and returns no holder, when the lock's holder is not the run session's process", async (context) => {
    const { root, session: run } = await session(context, { env: { FAKE_LOCK: '0' } })
    context.onTestFinished(hold(root))
    const started = await startRunSession(run, { ...start, timeoutMs: 500 })
    if (started.state !== 'starting') {
      throw new Error(`the run session took no lock, yet: ${started.state}`)
    }
    const other = bystander(context)
    mkdirSync(join(root, 'tmp/factory/locks'), { recursive: true })
    writeFileSync(join(root, run.lock), JSON.stringify({ pid: other.pid, since: new Date().toISOString() }))

    expect(await run.host.stop(run)).toBeUndefined()
    expect(await signalled(other)).toBeNull()
    expect(() => process.kill(started.pid, 0)).not.toThrow()
  })

  it('keeps no copy of a forwarded variable', async (context) => {
    const { root, session: run } = await session(context, { env: { FAKE_LOCK: '0' } })

    await startRunSession(run, { ...start, forwarded: { TOKEN: 'forwarded' } })

    expect(readdirSync(join(root, 'tmp/factory/run-sessions'))).toEqual([])
  })

  it('runs the bernard of the directories the host puts first on the PATH, as a Coder workspace does', async (context) => {
    const { session: run } = await session(context, { env: { FAKE_LOCK: '0', FAKE_LINES: 'driven' }, onBin: true })

    expect(await startRunSession(run, start)).toEqual({ state: 'exited', code: 0, log: 'driven\n' })
  })

  it('starts a feature again in the run session that ended, without killing it', async (context) => {
    const { root, session: run } = await session(context, { env: { FAKE_LOCK: '0', FAKE_LINES: 'again' } })
    await startRunSession(run, start)
    const server = serverPid(root)

    expect(await startRunSession(run, start)).toEqual({ state: 'exited', code: 0, log: 'again\n' })
    expect(serverPid(root)).toBe(server)
  })

  it('hides from a run started again a variable the working copy no longer sets', async (context) => {
    const env = { FAKE_LOCK: '0', FAKE_ECHO: 'TOKEN' }
    const { root, session: run } = await session(context, { env: { ...env, TOKEN: 'stale' } })
    await startRunSession(run, start)
    const settings = { bernard: [join(root, 'fake-bernard')], env: { ...testEnv(), HOME: root, ...env } }

    const started = await startRunSession({ ...run, host: checkoutHost(root, settings) }, start)

    expect(started).toEqual({ state: 'exited', code: 0, log: 'TOKEN=\n' })
  })

  it("gives tmux's own error when it cannot start the run session, and names no other bernard", async (context) => {
    const { root, session: run } = await session(context)
    const failing = withTmux(root, {
      run,
      tmux: `case "$*" in *new-session*) echo 'server exited unexpectedly' >&2; return 1 ;; esac`,
    })

    await expect(startRunSession(failing, start)).rejects.toThrow(
      new RunnerError(
        `the run session of feature invoices cannot start in the checkout ${root}: server exited unexpectedly`,
      ),
    )
    expect(readdirSync(join(root, 'tmp/factory/run-sessions'))).toEqual([])
  })

  it('names the process of another bernard that started the feature in between', async (context) => {
    const { root, session: run } = await session(context)
    context.onTestFinished(hold(root))
    const late = withTmux(root, {
      run,
      tmux: `case "$*" in
        *new-session*) command tmux "$@"; until [ -s ${run.pid} ]; do sleep 0.05; done; echo 'duplicate session: run-invoices' >&2; return 1 ;;
      esac`,
    })

    const refused = await startRunSession(late, start).catch((error: unknown) => error)

    const pid = readFileSync(join(root, run.pid), 'utf8').trim()
    expect(refused).toEqual(
      new FeatureHeldError(
        `feature invoices is driven by process ${pid} in run session run-invoices of the checkout ${root}: \`bernard attach invoices\` follows it, answer it from \`bernard status\` once it stalls`,
      ),
    )
  })

  it('refuses to start where tmux is missing, naming the working copy', async (context) => {
    const { root, session: run } = await session(context)
    const shell = checkoutShellHost(root, { bernard: [], env: testEnv() })
    const bare = {
      ...run,
      host: tmuxRunHost({
        ...shell,
        shell: (script, options) => shell.shell(`tmux() { return 127; }\n${script}`, options),
      }),
    }

    await expect(startRunSession(bare, start)).rejects.toThrow(
      `the run session of feature invoices needs tmux, which the checkout ${root} lacks: install it there, or run with --foreground`,
    )
  })

  it.for(['driver', 'stop'] as const)(
    'cannot tell who drives the feature when the shell of the run host fails, asking its %s',
    async (ask, context) => {
      const { root, session: run } = await session(context)
      const shell = checkoutShellHost(root, { bernard: [], env: testEnv() })
      const lost = {
        ...run,
        host: tmuxRunHost({
          ...shell,
          shell: async () => ({ code: 255, stdout: '', stderr: 'ssh: connection lost\n', timedOut: false }),
        }),
      }

      await expect(lost.host[ask](lost)).rejects.toThrow(
        new HolderUnknownError(
          `cannot tell whether a process drives feature invoices in the checkout ${root}: ssh: connection lost`,
        ),
      )
    },
  )

  it.for(['driver', 'stop'] as const)(
    'refuses to ask its %s where tmux is missing, naming the working copy',
    async (ask, context) => {
      const { root, session: run } = await session(context)
      const shell = checkoutShellHost(root, { bernard: [], env: testEnv() })
      const bare = {
        ...run,
        host: tmuxRunHost({
          ...shell,
          shell: (script, options) => shell.shell(`tmux() { return 127; }\n${script}`, options),
        }),
      }

      await expect(bare.host[ask](bare)).rejects.toThrow(
        `the run session of feature invoices needs tmux, which the checkout ${root} lacks: install it there, or run with --foreground`,
      )
    },
  )

  it('finds no process driving the feature when its run session is not there', async (context) => {
    const { session: run } = await session(context)

    expect(await run.host.driver(run)).toBeUndefined()
    expect(await run.host.stop(run)).toBeUndefined()
  })
})

const GATED = {
  config: `export default {
  harness: 'claude-code',
  project: { name: 'Acme' },
  adapters: { forge: { type: 'github' }, runner: { type: 'local' } },
  defaultPipeline: 'main',
}
`,
  pipelines: `export default { pipelines: {
  main: {
    upstream: { start: 'plan', steps: { plan: { prompt: 'plan', onPass: 'tickets' }, tickets: { prompt: 'tickets', onPass: 'DELIVER' } } },
    downstream: { start: 'report', steps: { report: { prompt: 'report', onPass: 'DONE' } } }, delivery: { graphs: { ticket: { start: 'build', steps: { build: { prompt: 'build', onPass: 'review' }, review: { gate: true, onPass: 'ticket-report' }, 'ticket-report': { segment: 'ticket-report', exits: { reported: 'DONE' } } } } } },
  },
} }
`,
}

describe.concurrent('bernard run in a run session', () => {
  it('returns once the run session drives the feature, and attach follows the run until it stalls, exiting 1', async ({
    onTestFinished,
  }) => {
    const project = cliProject(GATED, onTestFinished)
    onTestFinished(() => killRunServer(project.cwd))

    const started = await project.bernard(['run', 'invoices'])

    expect(started.status, started.output).toBe(0)
    expect(started.stdout).toMatch(/✓ feature invoices runs in its run session in the checkout .+, process \d+/)
    const attached = await project.bernard(['attach', 'invoices'])
    expect(attached.status, attached.output).toBe(1)
    expect(attached.stdout).toContain('ticket 01  waiting on a human at review')
  })

  it("refuses to drive a run whose working copy's environment lacks the Claude Code credential", async ({
    onTestFinished,
  }) => {
    const project = cliProject(GATED, onTestFinished)

    const refused = await project.bernard(['run', 'invoices', '--foreground', '--checked'], {
      CLAUDE_CODE_OAUTH_TOKEN: '',
    })

    expect(refused.status, refused.output).toBe(1)
    expect(refused.stderr).toContain(
      "✗ no Claude Code token: set CLAUDE_CODE_OAUTH_TOKEN (`claude setup-token`), ANTHROPIC_API_KEY, or CLAUDE_CODE_USE_VERTEX=1 with ANTHROPIC_VERTEX_PROJECT_ID in the working copy's environment, or forward it with `--forward <NAME>`",
    )
  })
})
