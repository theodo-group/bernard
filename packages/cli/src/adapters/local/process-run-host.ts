import { spawn } from 'node:child_process'
import {
  closeSync,
  existsSync,
  mkdirSync,
  openSync,
  readFileSync,
  readSync,
  renameSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { dirname, join } from 'node:path'
import { StringDecoder } from 'node:string_decoder'
import { FeatureHeldError, heldBy, holderOf, lockedBy, stopHolder, takeFeature } from '#cli/processes/lock.ts'
import { RecordError } from '#cli/records/records.ts'
import type { RunHost, RunHostOptions, RunSession, RunSessionStart, RunStart } from '#cli/runners/run-host.ts'
import { sleep } from '#cli/time.ts'

// Warning: the run's process outlives the bernard that starts it, so a wrapper of its own, run by `node -e`, writes
// the pid of the run and its exit code next to its log, as the tmux run session does. Each is renamed into place: a
// reader would take a file still empty for a 0, so a failed run for a success.
const WRAPPER = `const { spawn } = require('node:child_process')
const { renameSync, writeFileSync } = require('node:fs')
const [pidFile, exitFile, command, ...args] = process.argv.slice(1)
const child = spawn(command, args, { stdio: 'inherit', windowsHide: true })
const write = (file, number) => { writeFileSync(file + '.tmp', String(number)); renameSync(file + '.tmp', file) }
const done = (code) => { write(exitFile, code); process.exit(code) }
child.on('spawn', () => write(pidFile, child.pid))
child.on('error', () => done(127))
child.on('exit', (code) => done(code ?? 1))
`

interface Files {
  log: string
  pid: string
  exit: string
  wrapper: string
  lock: string
}

interface Wrapper {
  pid: number | undefined
  exited: () => boolean
}

type Host = Pick<RunHostOptions, 'root' | 'bernard' | 'env'> & { where: string }

interface Kept {
  host: Host
  session: RunSession
}

export function processRunHost({ root, bernard, env }: Pick<RunHostOptions, 'root' | 'bernard' | 'env'>): RunHost {
  const host: Host = { root, bernard, env, where: `the checkout ${root}` }
  return {
    where: host.where,
    startRun: (session, start) => startRun({ host, session }, start),
    attach: (session, follow) => attach({ host, session }, follow),
    driver: async (session) => holderOf(filesOf(root, session).lock),
    stop: async (session) => stopHolder(filesOf(root, session).lock),
  }
}

function filesOf(root: string, session: RunSession): Files {
  return {
    log: join(root, session.log),
    pid: join(root, session.pid),
    exit: join(root, session.exit),
    wrapper: join(root, dirname(session.pid), 'run-session.wrapper.pid'),
    lock: join(root, session.lock),
  }
}

function numberIn(file: string): number | undefined {
  try {
    const text = readFileSync(file, 'utf8').trim()
    const value = Number(text)
    return text !== '' && Number.isInteger(value) ? value : undefined
  } catch {
    return undefined
  }
}

function alive(pid: number): boolean {
  try {
    process.kill(pid, 0)
    return true
  } catch (error) {
    return error instanceof Error && 'code' in error && error.code === 'EPERM'
  }
}

// Warning: a run that ended is still running until its wrapper, which may be slow to, has written its exit code.
function running(files: Files): number | undefined {
  if (numberIn(files.exit) !== undefined) {
    return undefined
  }
  return [numberIn(files.pid), numberIn(files.wrapper)].find((pid) => pid !== undefined && alive(pid))
}

const finalCode = (files: Files) => numberIn(files.exit) ?? 1

const logOf = (files: Files) => (existsSync(files.log) ? readFileSync(files.log, 'utf8') : '')

async function startRun({ host, session }: Kept, start: RunStart): Promise<RunSessionStart> {
  const files = filesOf(host.root, session)
  const held = heldBy(session.feature)
  // Warning: of two starts of a feature, one goes on, the other is refused before it truncates the progress log.
  const release = takeFeature(`${files.lock}.start`, { refused: held })
  try {
    const holder = holderOf(files.lock)
    if (holder !== undefined) {
      throw new FeatureHeldError(held(holder))
    }
    const pid = running(files)
    if (pid !== undefined) {
      throw new FeatureHeldError(startedMessage({ host, session }, pid))
    }
    const wrapper = spawnRun({ host, files }, start)
    return await booted(files, { wrapper, start })
  } finally {
    release()
  }
}

function startedMessage({ host, session: { feature } }: Kept, pid: number): string {
  return `feature ${feature} is driven by process ${pid} in ${host.where}: \`bernard attach ${feature}\` follows it, answer it from \`bernard status\` once it stalls`
}

function spawnRun({ host, files }: { host: Host; files: Files }, { args, forwarded }: RunStart): Wrapper {
  rmSync(files.pid, { force: true })
  rmSync(files.exit, { force: true })
  rmSync(files.wrapper, { force: true })
  mkdirSync(dirname(files.log), { recursive: true })
  const [command = '', ...rest] = host.bernard
  const out = openSync(files.log, 'w')
  try {
    const wrapper = spawn(
      process.execPath,
      ['-e', WRAPPER, files.pid, files.exit, command, ...rest, ...args, '--foreground', '--checked'],
      {
        cwd: host.root,
        detached: true,
        windowsHide: true,
        stdio: ['ignore', out, out],
        env: { ...host.env, ...forwarded },
      },
    )
    let exited = false
    wrapper.on('error', () => {
      exited = true
    })
    wrapper.on('exit', () => {
      exited = true
    })
    if (wrapper.pid !== undefined) {
      writeFileSync(`${files.wrapper}.tmp`, String(wrapper.pid))
      renameSync(`${files.wrapper}.tmp`, files.wrapper)
    }
    wrapper.unref()
    return { pid: wrapper.pid, exited: () => exited }
  } finally {
    closeSync(out)
  }
}

async function booted(
  files: Files,
  { wrapper, start }: { wrapper: Wrapper; start: RunStart },
): Promise<RunSessionStart> {
  const ended = endedOf(files)
  const { pid: starting, exited } = wrapper
  const deadline = Date.now() + (start.timeoutMs ?? 60_000)
  for (;;) {
    // Warning: asked before the exit code is read, which the wrapper writes before it exits.
    const over = starting === undefined || exited()
    const code = numberIn(files.exit)
    if (code !== undefined || over) {
      return { state: 'exited', code: code ?? 1, log: logOf(files) }
    }
    const pid = numberIn(files.pid)
    if (pid !== undefined && lockedBy(files.lock) === pid) {
      return { state: 'driving', pid, ended }
    }
    if (Date.now() >= deadline) {
      return { state: 'starting', pid: pid ?? starting, ended }
    }
    await sleep(start.pollMs ?? 100)
  }
}

function endedOf(files: Files): () => Promise<number> {
  return async () => {
    for (;;) {
      if (running(files) === undefined) {
        return finalCode(files)
      }
      await sleep(1000)
    }
  }
}

async function attach({ host, session }: Kept, { write }: { write: (chunk: string) => void }): Promise<number> {
  const files = filesOf(host.root, session)
  if (!existsSync(files.log)) {
    throw new RecordError(
      `feature ${session.feature} has no run session in ${host.where}: \`bernard run ${session.feature}\` starts one`,
    )
  }
  const file = openSync(files.log, 'r')
  try {
    let offset = 0
    // A multibyte character split between two reads is held until its last byte is read.
    const decoder = new StringDecoder('utf8')
    const drain = () => {
      const buffer = Buffer.alloc(64 * 1024)
      for (let read = readSync(file, buffer, 0, buffer.length, offset); read > 0; ) {
        write(decoder.write(buffer.subarray(0, read)))
        offset += read
        read = readSync(file, buffer, 0, buffer.length, offset)
      }
    }
    for (;;) {
      const live = running(files) !== undefined
      drain()
      if (!live) {
        const code = finalCode(files)
        drain()
        return code
      }
      await sleep(500)
    }
  } finally {
    closeSync(file)
  }
}
