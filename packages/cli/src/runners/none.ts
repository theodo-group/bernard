import { quote } from './shell.ts'
import { STARTED, type Supervisor } from './supervisor.ts'

// Under git's own folder of the working copy, so that no step's changes, and no record, ever hold it. One per step:
// the lanes of a parallel step run in one working copy at once.
const PID_FILES = '"$(git rev-parse --git-dir)"/bernard-step-'
const pidFile = (name: string) => `${PID_FILES}${quote(`${name}.pid`)}`

// Warning: the launch is started by its absolute path, so that a pid the system gave again to another working copy's
// step never matches this one's.
const HERE = '"$(pwd -P)"'

// Warning: Git Bash's ps has no -o and it ships no pgrep: there, a process's arguments and children are read from
// /proc instead.
const ARGS_OF = `args_of() { ps -o args= -p "$1" 2>/dev/null || tr '\\0' ' ' 2>/dev/null < "/proc/$1/cmdline" || true; }`

const KILL_TREE = [
  ARGS_OF,
  'children() {',
  '  if command -v pgrep >/dev/null 2>&1; then pgrep -P "$1" 2>/dev/null || true; return; fi',
  '  for file in /proc/[0-9]*/ppid; do',
  '    if [ "$(cat "$file" 2>/dev/null)" = "$1" ]; then basename "$(dirname "$file")"; fi',
  '  done',
  '}',
  'tree() { echo "$1"; for child in $(children "$1"); do tree "$child"; done; }',
  'kill_tree() {',
  '  pids=$(tree "$1")',
  '  kill -TERM $pids 2>/dev/null || true',
  '  for _ in 1 2 3 4 5 6 7 8 9 10; do',
  '    alive=""',
  '    for each in $pids; do if kill -0 "$each" 2>/dev/null; then alive=yes; fi; done',
  '    [ -n "$alive" ] || break',
  '    sleep 0.5',
  '  done',
  '  kill -KILL $pids 2>/dev/null || true',
  '}',
].join('\n')

// Warning: the attempt shares the run's process group, so that a closed terminal stops it as it stops the run: a stop
// kills its process tree instead, the parents first listed, so that a launch script never records the exit of a child
// it just lost.
const stopLike = (file: string, like: string) => [
  `pid=$(cat ${file} 2>/dev/null || true)`,
  `args=$( [ -n "$pid" ] && args_of "$pid")`,
  `if [[ -n "$pid" && "$args" == ${like} ]]; then kill_tree "$pid"; fi`,
  `rm -f ${file}`,
]

const launched = (script: string) => `*${HERE}/${quote(script)}*`

export const none: Supervisor = {
  kind: 'none',
  package: undefined,
  probe: 'true',
  held: true,
  start: ({ name, script }) =>
    [
      KILL_TREE,
      // Warning: a non-interactive shell starts its background job with SIGINT ignored, which Ctrl-C at the run's
      // terminal then never reaches: the held shell stops the attempt itself, the job it started, which the pid file
      // may not name yet.
      `trap 'for job in $(jobs -p); do kill_tree "$job"; done; rm -f ${pidFile(name)}; exit 130' INT TERM HUP`,
      `bash ${HERE}/${quote(script)} </dev/null >/dev/null 2>&1 &`,
      'pid=$!',
      `printf '%s\\n' "$pid" > ${pidFile(name)}`,
      `echo ${STARTED}`,
      'wait "$pid" || true',
      `if [ "$(cat ${pidFile(name)} 2>/dev/null || true)" = "$pid" ]; then rm -f ${pidFile(name)}; fi`,
    ].join('\n'),
  running: ({ name, script }) =>
    [
      ARGS_OF,
      `pid=$(cat ${pidFile(name)} 2>/dev/null || true)`,
      `[ -n "$pid" ] && kill -0 "$pid" 2>/dev/null && [[ "$(args_of "$pid")" == ${launched(script)} ]]`,
    ].join('\n'),
  stop: ({ name, script }) => [KILL_TREE, ...stopLike(pidFile(name), launched(script))].join('\n'),
  detachedRunning: 'false',
  stopAll: (stepsFolder, keep) =>
    [
      KILL_TREE,
      `for file in ${PID_FILES}*.pid; do`,
      '  [ -e "$file" ] || continue',
      `  name=$(basename "$file" .pid | sed 's/^bernard-step-//')`,
      `  case " ${keep.join(' ')} " in *" $name "*) continue ;; esac`,
      ...stopLike('"$file"', `*${HERE}/${quote(`${stepsFolder}/`)}*/launch.sh*`).map((line) => `  ${line}`),
      'done',
    ].join('\n'),
}
