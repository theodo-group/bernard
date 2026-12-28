import { quote } from '#cli/runners/shell.ts'
import type { Supervisor } from '#cli/runners/supervisor.ts'

const SERVER = `server="bernard-$(pwd -P | cksum | cut -d' ' -f1)"`

const PROBE = 'tmux -V >/dev/null 2>&1'

// Warning: a session may ignore SIGHUP, which closing its pane sends: its process group gets TERM, and KILL only once
// the group outlives its grace, as the pane's own shell dies at once.
const STOP_SESSION = [
  'stop_session() {',
  `  pid=$(tmux -L "$server" list-panes -t "=$1" -F '#{pane_pid}' 2>/dev/null | head -n 1 || true)`,
  '  if [ -n "$pid" ]; then',
  '    kill -TERM -- "-$pid" 2>/dev/null || kill -TERM "$pid" 2>/dev/null || true',
  '    for _ in 1 2 3 4 5 6 7 8 9 10; do kill -0 -- "-$pid" 2>/dev/null || break; sleep 0.5; done',
  '    kill -KILL -- "-$pid" 2>/dev/null || true',
  '  fi',
  '  tmux -L "$server" kill-session -t "=$1" 2>/dev/null || true',
  '}',
].join('\n')

const session = (name: string) => `step-${name}`

export const tmux: Supervisor = {
  kind: 'tmux',
  package: 'tmux',
  probe: PROBE,
  held: false,
  start: ({ name, script }) =>
    [
      SERVER,
      // Warning: the server reads no tmux config, whose `remain-on-exit`, say, would keep an ended step running.
      `tmux -L "$server" -f /dev/null new-session -d -s ${quote(session(name))} -c "$PWD" ${quote(`bash ${quote(script)}`)}`,
    ].join('\n'),
  running: ({ name }) =>
    [SERVER, `tmux -L "$server" has-session -t ${quote(`=${session(name)}`)} 2>/dev/null`].join('\n'),
  stop: ({ name }) => [SERVER, STOP_SESSION, `stop_session ${quote(session(name))}`].join('\n'),
  // Warning: only the step sessions are stopped: the working copy's server may hold others, such as a detached run's.
  detachedRunning: [
    `if ${PROBE}; then`,
    SERVER,
    `tmux -L "$server" list-sessions -F '#{session_name}' 2>/dev/null | grep -q '^step-'`,
    'else',
    'false',
    'fi',
  ].join('\n'),
  stopAll: (_, keep) =>
    [
      `if ${PROBE}; then`,
      SERVER,
      STOP_SESSION,
      `for other in $(tmux -L "$server" list-sessions -F '#{session_name}' 2>/dev/null | grep '^step-' || true); do`,
      `  case " ${keep.map(session).join(' ')} " in *" $other "*) ;; *) stop_session "$other" ;; esac`,
      'done',
      'fi',
    ].join('\n'),
}
