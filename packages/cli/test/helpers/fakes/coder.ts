import { execFileSync } from 'node:child_process'
import { chmodSync, mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { tempFolder } from '@bernard/testing/temp-folder'
import { testEnv } from '#cli-test/helpers/machine/test-env.ts'

// A \`drop\` file in the fake's folder makes its next \`ssh\` drop its connection after a second, exit 255, and
// leave the script running in the workspace, as a dropped \`coder ssh\` leaves it. A \`drop\` file that holds text drops
// the next \`ssh\` whose script holds it. A \`refuse\` file makes every \`ssh\` whose script holds its text exit 255,
// as a connection that never comes back. A \`hang\` file makes every \`ssh\` sleep, recording its pid in \`ssh-pids\`, as a
// \`coder ssh\` to an unreachable agent never answers; a \`hang\` file that holds text makes only an \`ssh\` whose script
// holds it sleep. A \`no-tmux\` file is sourced by each \`ssh\` first, as a workspace image without tmux. An \`outdated-<workspace>\` file marks the workspace outdated until \`update\`.
// \`stop\` records the workspace in \`stopped\` and marks it with a \`stopped-<workspace>\` file, which \`list\` shows as a
// stopped build until \`start\`, which records it in \`started\`.
const FAKE_CODER = `#!/bin/sh
case "$1" in
  list)
    printf '['; sep=''
    for w in $(ls "$FAKE_CODER_DIR/workspaces"); do
      agent='connected ready'; [ -f "$FAKE_CODER_DIR/agents/$w" ] && agent=$(cat "$FAKE_CODER_DIR/agents/$w")
      outdated=false; [ -f "$FAKE_CODER_DIR/outdated-$w" ] && outdated=true
      status=running; [ -f "$FAKE_CODER_DIR/stopped-$w" ] && status=stopped
      set -- $agent
      printf '%s{"name":"%s","outdated":%s,"latest_build":{"status":"%s","resources":[{"agents":[{"status":"%s","lifecycle_state":"%s"}]}]}}' "$sep" "$w" "$outdated" "$status" "$1" "$2"; sep=','
    done
    printf ']' ;;
  restart) echo "$2" >> "$FAKE_CODER_DIR/restarted"; rm -f "$FAKE_CODER_DIR/agents/$2" ;;
  update) echo "$2" >> "$FAKE_CODER_DIR/updated"; rm -f "$FAKE_CODER_DIR/outdated-$2" ;;
  delete) echo "$2" >> "$FAKE_CODER_DIR/deleted"; rm -rf "$FAKE_CODER_DIR/workspaces/$2" ;;
  stop) echo "$2" >> "$FAKE_CODER_DIR/stopped"; touch "$FAKE_CODER_DIR/stopped-$2" ;;
  start) echo "$2" >> "$FAKE_CODER_DIR/started"; rm -f "$FAKE_CODER_DIR/stopped-$2" ;;
  ssh)
    if [ -f "$FAKE_CODER_DIR/no-tmux" ]; then export BASH_ENV="$FAKE_CODER_DIR/no-tmux"; fi
    if [ -f "$FAKE_CODER_DIR/hang" ]; then
      pattern=$(cat "$FAKE_CODER_DIR/hang")
      script=$(cat; echo .)
      if [ -z "$pattern" ] || printf '%s' "$script" | grep -qF -- "$pattern"; then
        echo "$$" >> "$FAKE_CODER_DIR/ssh-pids"
        exec sleep 3600
      fi
      printf '%s' "\${script%.}" | HOME="$FAKE_CODER_DIR/workspaces/$2" exec bash -s
    fi
    if [ -f "$FAKE_CODER_DIR/refuse" ]; then
      script=$(cat; echo .)
      if printf '%s' "$script" | grep -qF -- "$(cat "$FAKE_CODER_DIR/refuse")"; then exit 255; fi
      printf '%s' "\${script%.}" | HOME="$FAKE_CODER_DIR/workspaces/$2" exec bash -s
    fi
    if [ -f "$FAKE_CODER_DIR/drop" ]; then
      pattern=$(cat "$FAKE_CODER_DIR/drop")
      script=$(cat; echo .)
      if [ -z "$pattern" ] || printf '%s' "$script" | grep -qF -- "$pattern"; then
        rm -f "$FAKE_CODER_DIR/drop"
        printf '%s' "\${script%.}" | HOME="$FAKE_CODER_DIR/workspaces/$2" bash -s >/dev/null 2>&1 &
        sleep 1; exit 255
      fi
      printf '%s' "\${script%.}" | HOME="$FAKE_CODER_DIR/workspaces/$2" exec bash -s
    fi
    HOME="$FAKE_CODER_DIR/workspaces/$2" exec bash -s ;;
  *) exit 1 ;;
esac
`

export const remoteOf = (dir: string) => join(dir, 'remote.git')
export const run = (cwd: string, ...args: string[]) => execFileSync('git', args, { cwd, encoding: 'utf8' }).trim()

export const workspace = (dir: string, { name, branch }: { name: string; branch?: string | undefined }) => {
  const home = join(dir, 'workspaces', name)
  mkdirSync(home, { recursive: true })
  run(home, 'clone', '-q', remoteOf(dir), 'work')
  const work = join(home, 'work')
  run(work, 'config', 'user.email', 'factory@example.com')
  run(work, 'config', 'user.name', 'factory')
  if (branch !== undefined) {
    run(work, 'checkout', '-q', '--no-track', '-b', branch)
  }
  return work
}

/** A fake `coder` and a bare remote seeded with `main`: the folder that holds them. */
export function fakeCoder(): string {
  return seeded('factory-coder-runner-')
}

/** The environment a runner runs the fake `coder` of `dir` in: first on the PATH. */
export const coderEnv = (dir: string) => ({
  ...testEnv({ fakes: [join(dir, 'bin')] }),
  FAKE_CODER_DIR: dir,
})

export function refusingCoder(bin: string): string {
  mkdirSync(bin, { recursive: true })
  writeFileSync(join(bin, 'coder'), '#!/bin/sh\nexit 1\n', { mode: 0o755 })
  return bin
}

function seeded(prefix: string): string {
  const dir = tempFolder(prefix)
  mkdirSync(join(dir, 'bin'))
  mkdirSync(join(dir, 'workspaces'))
  mkdirSync(join(dir, 'agents'))
  writeFileSync(join(dir, 'bin', 'coder'), FAKE_CODER)
  chmodSync(join(dir, 'bin', 'coder'), 0o755)
  run(dir, 'init', '-q', '--bare', '-b', 'main', remoteOf(dir))
  const seed = join(dir, 'seed')
  run(dir, 'init', '-q', '-b', 'main', seed)
  writeFileSync(join(seed, 'README.md'), 'demo\n')
  run(seed, 'add', '.')
  run(seed, '-c', 'user.email=a@b.c', '-c', 'user.name=a', 'commit', '-q', '-m', 'init')
  run(seed, 'push', '-q', remoteOf(dir), 'HEAD:main')
  return dir
}
