import { randomUUID } from 'node:crypto'
import { dirname, join } from 'node:path'
import { FeatureHeldError, type Holder, HolderSchema, HolderUnknownError } from '#cli/processes/lock.ts'
import { RecordError, RunnerError } from '#cli/records/records.ts'
import { sleep } from '#cli/time.ts'
import { awakeClock } from './awake-clock.ts'
import { heldMessage } from './held-message.ts'
import { type RunHost, type RunSession, type RunSessionStart, type RunStart, runSessionName } from './run-host.ts'
import { quote, type Shell } from './shell.ts'

export interface ShellHost {
  where: string
  shell: Shell
  bernard: string[]
  bin: string[]
}

interface Kept {
  host: ShellHost
  session: RunSession
}

type Pane = { alive: true; pid: number } | { alive: false; code: number } | undefined

export function tmuxRunHost(host: ShellHost): RunHost {
  return {
    where: host.where,
    startRun: (session, start) => startRun({ host, session }, start),
    attach: (session, follow) => attach({ host, session }, follow),
    driver: (session) => driver({ host, session }),
    stop: (session) => stop({ host, session }),
  }
}

// Warning: the run server is not the step sessions' one, and reads no tmux config. The pane's pid and exit status are
// not tmux's: its shell is not the run's process, and tmux 3.3a, Debian bookworm's, loses the exit status of a process
// that ends at once. The session's own files hold both.
const prelude = (session: RunSession) =>
  [
    'tmux -V >/dev/null 2>&1 || exit 127',
    `server="bernard-run-$(pwd -P | cksum | cut -d' ' -f1)"`,
    'run_tmux() { tmux -L "$server" -f /dev/null "$@"; }',
    `session=${quote(runSessionName(session.feature))}`,
    'pane() {',
    `  dead=$(run_tmux list-panes -t "=$session" -F '#{pane_dead}' 2>/dev/null | head -n 1)`,
    '  if [ -n "$dead" ]; then',
    `    echo "$dead $(cat ${quote(session.pid)} 2>/dev/null) $(cat ${quote(session.exit)} 2>/dev/null)"`,
    '  fi',
    '}',
  ].join('\n')

function paneOf(line: string): Pane {
  const [dead, pid, code] = line.trim().split(' ')
  if (dead === '0') {
    return { alive: true, pid: Number(pid) }
  }
  if (dead === '1') {
    return { alive: false, code: code === undefined || code === '' ? 1 : Number(code) }
  }
  return undefined
}

const NO_TMUX = 127

function noTmux({ host, session: { feature } }: Kept): RunnerError {
  return new RunnerError(
    `the run session of feature ${feature} needs tmux, which ${host.where} lacks: install it there, or run with --foreground`,
  )
}

function startScript({ host, session }: Kept, { args, forwarded }: Pick<RunStart, 'args' | 'forwarded'>) {
  const env = join(session.forwarding, `${session.feature}.${randomUUID()}.env`)
  const command = [
    `. ${quote(env)}; rm -f ${quote(env)};`,
    ...host.bin.map((dir) => `PATH="$PWD"/${quote(dir)}:"$PATH";`),
    `sh -c ${quote(`echo "$$" > "$0"; exec "$@"`)} ${quote(session.pid)}`,
    `${[...host.bernard, ...args].map(quote).join(' ')} --foreground --checked > ${quote(session.log)} 2>&1;`,
    `printf '%s\\n' "$?" > ${quote(session.exit)}`,
  ].join(' ')
  const run = quote(`exec env -i PATH="$PATH" bash -c ${quote(command)}`)
  const exports = Object.entries(forwarded).map(([name, value]) => quote(`export ${name}=${quote(value)}`))
  return [
    'set -u',
    prelude(session),
    'current=$(pane)',
    'case "$current" in',
    `  '0 '*) echo "alive $current"; exit 0 ;;`,
    'esac',
    `mkdir -p ${quote(dirname(session.log))} ${quote(session.forwarding)}`,
    `rm -f ${quote(session.pid)} ${quote(session.exit)}`,
    // Warning: the session gets the environment of this shell, not the run server's, which a former start set; the
    // forwarded variables come last, so they win. Written through printf, a builtin: no value is ever an argument.
    `(umask 077 && { (unset TMUX TMUX_PANE; export -p); printf '%s\\n' ${exports.join(' ')}; } > ${quote(env)})`,
    'start() {',
    '  case "$current" in',
    // Warning: an ended session is respawned, never killed: a server whose last session is killed exits, and a
    // new-session that reaches it meanwhile fails.
    `    '1 '*) run_tmux respawn-pane -t "=$session:" -c "$PWD" ${run} ;;`,
    `    *) run_tmux start-server \\; set-option -g remain-on-exit on \\; new-session -d -s "$session" -c "$PWD" ${run} ;;`,
    '  esac',
    '}',
    'if start; then',
    `  for _ in $(seq 1 100); do [ -s ${quote(session.pid)} ] && break; sleep 0.05; done`,
    `  echo "started $(cat ${quote(session.pid)} 2>/dev/null)"`,
    'else',
    `  rm -f ${quote(env)}`,
    '  current=$(pane)',
    `  case "$current" in '0 '*) echo "alive $current" ;; *) exit 1 ;; esac`,
    'fi',
  ].join('\n')
}

interface State {
  pane: Pane
  holder: Holder | undefined
}

function stateOf(stdout: string): State {
  const [first = '', ...rest] = stdout.split('\n')
  const locked = HolderSchema.safeParse(safeJson(rest.join('\n')))
  return { pane: paneOf(first), holder: locked.success ? locked.data : undefined }
}

const driving = ({ pane, holder }: State) => (pane?.alive === true && holder?.pid === pane.pid ? holder : undefined)

const readScript = (session: RunSession) =>
  [prelude(session), 'pane', `cat ${quote(session.lock)} 2>/dev/null || true`].join('\n')

async function paneState({ host, session }: Kept): Promise<State> {
  return stateOf((await host.shell(readScript(session))).stdout)
}

function cannotTell({ host, session }: Kept, stderr: string): HolderUnknownError {
  return new HolderUnknownError(
    `cannot tell whether a process drives feature ${session.feature} in ${host.where}: ${stderr.trim()}`,
  )
}

async function holderUnknownWhenUnanswered<T>(call: () => Promise<T>): Promise<T> {
  try {
    return await call()
  } catch (error) {
    throw error instanceof RunnerError ? new HolderUnknownError(error.message) : error
  }
}

async function driver(kept: Kept): Promise<Holder | undefined> {
  const { code, stdout, stderr } = await holderUnknownWhenUnanswered(() => kept.host.shell(readScript(kept.session)))
  if (code === NO_TMUX) {
    throw noTmux(kept)
  }
  if (code !== 0) {
    throw cannotTell(kept, stderr)
  }
  return driving(stateOf(stdout))
}

// Warning: the guard and the signal run in one script, so the pane cannot change between them. It prints what
// `paneState` reads, and only once it signalled the lock's holder, the pane's own process.
function stopScript(session: RunSession): string {
  return [
    prelude(session),
    'current=$(pane)',
    `lock=$(cat ${quote(session.lock)} 2>/dev/null || true)`,
    `locked=$(printf '%s' "$lock" | sed -n 's/.*"pid": *\\([0-9][0-9]*\\).*/\\1/p' | head -n 1)`,
    '[ -n "$locked" ] || exit 0',
    'case "$current" in',
    `  "0 $locked "*) kill -TERM "$locked" 2>/dev/null && printf '%s\\n%s\\n' "$current" "$lock" ;;`,
    'esac',
  ].join('\n')
}

async function stop(kept: Kept): Promise<Holder | undefined> {
  const { code, stdout, stderr } = await holderUnknownWhenUnanswered(() => kept.host.shell(stopScript(kept.session)))
  if (code === NO_TMUX) {
    throw noTmux(kept)
  }
  if (code !== 0 && code !== 1) {
    throw cannotTell(kept, stderr)
  }
  return driving(stateOf(stdout))
}

function safeJson(text: string): unknown {
  try {
    return JSON.parse(text)
  } catch {
    return undefined
  }
}

async function logOf({ host, session }: Kept): Promise<string> {
  return (await host.shell(`cat ${quote(session.log)} 2>/dev/null || true`)).stdout
}

function unanswered(error: unknown): undefined {
  if (error instanceof RunnerError) {
    return undefined
  }
  throw error
}

function endedOf(kept: Kept): () => Promise<number> {
  return async () => {
    for (;;) {
      const state = await paneState(kept).catch(unanswered)
      if (state === undefined) {
        await sleep(1000)
        continue
      }
      const { pane } = state
      if (pane === undefined) {
        return 1
      }
      if (!pane.alive) {
        return pane.code
      }
      await sleep(1000)
    }
  }
}

async function startRun(kept: Kept, start: RunStart): Promise<RunSessionStart> {
  const { host, session } = kept
  const started = await host.shell(startScript(kept, start))
  if (started.code === NO_TMUX) {
    throw noTmux(kept)
  }
  if (started.code !== 0) {
    throw new RunnerError(
      `the run session of feature ${session.feature} cannot start in ${host.where}: ${started.stderr.trim()}`,
    )
  }
  const [state = '', ...rest] = started.stdout.trim().split(' ')
  if (state === 'alive') {
    const pid = Number(rest[1])
    throw new FeatureHeldError(
      pid > 0
        ? heldMessage({ where: host.where, feature: session.feature, pid })
        : `feature ${session.feature} has just been started by another bernard in run session ${runSessionName(session.feature)} of ${host.where}: \`bernard attach ${session.feature}\` follows it`,
    )
  }
  const pid = Number(rest[0])
  const ended = endedOf(kept)
  const timeoutMs = start.timeoutMs ?? 60_000
  const clock = awakeClock({ longestGap: timeoutMs })
  const deadline = clock.now() + timeoutMs
  while (clock.now() < deadline) {
    const { pane, holder } = await paneState(kept)
    if (pane === undefined || !pane.alive) {
      return { state: 'exited', code: pane?.code ?? 1, log: await logOf(kept) }
    }
    if (holder?.pid === pid) {
      return { state: 'driving', pid, ended }
    }
    await sleep(start.pollMs ?? 100)
  }
  return { state: 'starting', pid, ended }
}

function followScript(session: RunSession): string {
  return [
    'set -u',
    prelude(session),
    `log=${quote(session.log)}`,
    'offset=0',
    'drain() {',
    '  size=0',
    '  if [ -f "$log" ]; then size=$(( $(wc -c < "$log") )); fi',
    '  if [ "$size" -lt "$offset" ]; then offset=0; fi',
    '  if [ "$size" -gt "$offset" ]; then tail -c +$((offset + 1)) "$log" | head -c $((size - offset)); offset=$size; fi',
    '}',
    'while :; do',
    '  current=$(pane)',
    '  drain',
    `  case "$current" in '0 '*) sleep 0.5 ;; *) break ;; esac`,
    'done',
    `code=\${current##* }`,
    `case "$current" in '1 '*) exit "\${code:-1}" ;; *) exit 1 ;; esac`,
  ].join('\n')
}

async function attach(kept: Kept, { write }: { write: (chunk: string) => void }): Promise<number> {
  const { host, session } = kept
  const found = await host.shell([prelude(session), 'pane', `[ -f ${quote(session.log)} ] && echo log`].join('\n'))
  if (found.code === NO_TMUX) {
    throw noTmux(kept)
  }
  if (found.stdout.trim() === '') {
    throw new RecordError(
      `feature ${session.feature} has no run session in ${host.where}: \`bernard run ${session.feature}\` starts one`,
    )
  }
  return (await host.shell(followScript(session), { onOutput: write, uncapped: true })).code
}
