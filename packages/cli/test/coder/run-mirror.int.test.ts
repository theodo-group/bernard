import { execFileSync } from 'node:child_process'
import {
  appendFileSync,
  chmodSync,
  existsSync,
  mkdirSync,
  readFileSync,
  rmSync,
  statSync,
  utimesSync,
  writeFileSync,
} from 'node:fs'
import { dirname, join, relative } from 'node:path'
import { jsonlTelemetry } from '@bernard/telemetry/jsonl'
import { createRunList } from '@bernard/telemetry/runs/run-list'
import { tempFolder } from '@bernard/testing/temp-folder'
import { heard } from '@bernard/testing/waits'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createCoderRunMirror } from '#cli/adapters/coder/run/mirror.ts'
import { loadConfig } from '#cli/config.ts'
import type { MirrorRuns } from '#cli/runners/run-mirror.ts'
import { runsDir } from '#cli/telemetry.ts'
import { alive, gone, killLeft, OUTLIVES_THE_TEST } from '#cli-test/helpers/machine/processes.ts'
import { testEnv } from '#cli-test/helpers/machine/test-env.ts'
import { seen, written } from '#cli-test/helpers/runs/changes.ts'

// A fake `coder`: each folder of `workspaces` is a workspace, its `state` file holds its build status, its agent's
// status and lifecycle. Every call is logged in `calls`. `ssh` logs the workspace it reaches, prints the notice of a
// disabled direct connection as the real one does, and misbehaves as the workspace's `fault` file says: a `hangs`
// or `deaf` one records its pid and sleeps, the `deaf` one ignoring SIGTERM, a `find-broken` one runs a find that fails,
// a `vanishing` one a find that fails on a `*.tmp` renamed under it, a `renaming` one a tar that first renames every `*.tmp` file, as a snapshot being written is, a `long-line` one prints
// a hundred bytes with no newline, an `undated` one sends the archive without the date line that leads it.
// Warning: the `cut` one closes its stdout, then exits only once tar is gone: the order a loaded machine gives now and
// then, as a process closes its output before its parent can read its exit code.
const FAKE_CODER = `#!/bin/bash
echo "$1" >> "$FAKE_DIR/calls"
case "$1" in
  list)
    printf '['; sep=''
    for w in $(ls "$FAKE_DIR/workspaces"); do
      read build status lifecycle < "$FAKE_DIR/workspaces/$w/state"
      agents='"agents":[{"status":"'$status'","lifecycle_state":"'$lifecycle'"}]'
      if [ "$status" = none ]; then agents='"agents":[]'; fi
      printf '%s{"name":"%s","latest_build":{"status":"%s","resources":[{%s}]}}' "$sep" "$w" "$build" "$agents"; sep=','
    done
    printf ']' ;;
  ssh)
    echo "$2" >> "$FAKE_DIR/reached"
    echo "Direct connections disabled." >&2
    export HOME="$FAKE_DIR/workspaces/$2"
    case "$(cat "$HOME/fault" 2>/dev/null)" in
      broken) echo "ssh: the connection closed" >&2; exit 1 ;;
      silent) exit 141 ;;
      garbage) echo "not an archive"; exit 0 ;;
      long-line) printf '%0100d' 0; exit 0 ;;
      undated) bash -c "$5" | tail -n +2; exit 0 ;;
      cut)
        echo "not an archive"; exec >&-
        until [ -s "$FAKE_DIR/tar-pids" ]; do sleep 0.02; done
        while kill -0 "$(cat "$FAKE_DIR/tar-pids")" 2>/dev/null; do sleep 0.02; done
        echo "ssh: the connection closed" >&2; exit 1 ;;
      padded) bash -c "$5"; exec head -c 1048576 /dev/zero ;;
      growing) PATH="$FAKE_DIR/growing:$PATH" exec bash -c "$5" ;;
      find-broken) PATH="$FAKE_DIR/find-broken:$PATH" exec bash -c "$5" ;;
      vanishing) PATH="$FAKE_DIR/vanishing:$PATH" exec bash -c "$5" ;;
      renaming) PATH="$FAKE_DIR/renaming:$PATH" exec bash -c "$5" ;;
      hangs) echo $$ >> "$FAKE_DIR/ssh-pids"; exec ${OUTLIVES_THE_TEST} ;;
      deaf) trap '' TERM; echo $$ >> "$FAKE_DIR/ssh-pids"; exec ${OUTLIVES_THE_TEST} ;;
    esac
    exec bash -c "$5" ;;
  *) exit 1 ;;
esac
`

const FAKE_TAR = `#!/bin/bash
echo $$ >> "$FAKE_DIR/tar-pids"
if [ -f "$FAKE_DIR/tar-broken" ]; then echo "tar: cannot write into the runs folder" >&2; exit 2; fi
exec /usr/bin/env -i PATH=/usr/bin:/bin tar "$@"
`

// A tar that archives as asked, then complains as GNU tar does of a file that grew while it read it.
const GROWING_TAR = `#!/bin/bash
PATH=/usr/bin:/bin tar "$@"
echo "tar: ./refunds/trace.jsonl: file changed as we read it" >&2
exit 1
`

const BROKEN_FIND = `#!/bin/bash
echo "find: cannot read the runs folder" >&2
exit 1
`

// A find that fails as GNU find does of a `*.tmp` renamed under it, unless it is told to ignore the race.
const VANISHING_FIND = `#!/bin/bash
case " $* " in
  *" -ignore_readdir_race "*) PATH=/usr/bin:/bin exec find "$@" ;;
esac
echo "find: './refunds/state.json.tmp': No such file or directory" >&2
exit 1
`

const RENAMING_TAR = `#!/bin/bash
for file in $(PATH=/usr/bin:/bin find . -name '*.tmp'); do mv "$file" "\${file%.tmp}"; done
PATH=/usr/bin:/bin exec tar "$@"
`

const RECORDING_TAR = `#!/bin/bash
PATH=/usr/bin:/bin
case " $* " in
  *" -xf "*) tee "$FAKE_DIR/archive" | tar "$@" ;;
  *) exec tar "$@" ;;
esac
`

const script = (file: string, content: string) => {
  mkdirSync(dirname(file), { recursive: true })
  writeFileSync(file, content)
  chmodSync(file, 0o755)
}

let dir: string
let root: string
let env: Record<string, string | undefined>
let into: string

type Fault =
  | 'broken'
  | 'silent'
  | 'garbage'
  | 'long-line'
  | 'undated'
  | 'cut'
  | 'padded'
  | 'growing'
  | 'find-broken'
  | 'renaming'
  | 'vanishing'
  | 'hangs'
  | 'deaf'

const runsOf = (name: string) => join(dir, 'workspaces', name, 'work', relative(root, into), name.replace(/-plan$/, ''))
const setState = (name: string, state: string) => writeFileSync(join(dir, 'workspaces', name, 'state'), `${state}\n`)
const setFault = (name: string, fault: Fault | undefined) =>
  fault === undefined
    ? rmSync(join(dir, 'workspaces', name, 'fault'))
    : writeFileSync(join(dir, 'workspaces', name, 'fault'), fault)

const workspace = (name: string, { state, fault }: { state: string; fault?: Fault }) => {
  mkdirSync(runsOf(name), { recursive: true })
  writeFileSync(join(runsOf(name), 'trace.jsonl'), `${name}\n`)
  setState(name, state)
  if (fault) {
    setFault(name, fault)
  }
}
// Warning: find compares change times with a date to the second: a pass is started in a later second than the files
// it must not send again.
// biome-ignore lint/plugin/sleep: no event tells that the clock's second has passed, and a loaded machine only makes it later
const nextSecond = () => new Promise((resolve) => setTimeout(resolve, 1050 - (Date.now() % 1000)))

const copied = (feature: string) => existsSync(join(into, feature, 'trace.jsonl'))
const reached = () =>
  existsSync(join(dir, 'reached')) ? readFileSync(join(dir, 'reached'), 'utf8').split('\n').filter(Boolean).sort() : []

const logged = (file: string) =>
  existsSync(join(dir, file)) ? readFileSync(join(dir, file), 'utf8').split('\n').filter(Boolean) : []
const spawned = () => [...logged('ssh-pids'), ...logged('tar-pids')].map(Number)

const configDir = () => join(root, '.factory')
let mirrorRuns: MirrorRuns
const mirror = async (options: { signal?: AbortSignal; timeout?: number; killGrace?: number } = {}) =>
  mirrorRuns(await loadConfig(configDir()), { root, env, into, signal: new AbortController().signal, ...options })

beforeEach(async () => {
  dir = tempFolder('factory-run-mirror-')
  script(join(dir, 'coder'), FAKE_CODER)
  script(join(dir, 'tar'), FAKE_TAR)
  script(join(dir, 'growing', 'tar'), GROWING_TAR)
  script(join(dir, 'find-broken', 'find'), BROKEN_FIND)
  script(join(dir, 'renaming', 'tar'), RENAMING_TAR)
  script(join(dir, 'vanishing', 'find'), VANISHING_FIND)
  mirrorRuns = createCoderRunMirror()
  env = { ...testEnv({ fakes: [dir] }), FAKE_DIR: dir }
  root = join(dir, 'project')
  mkdirSync(configDir(), { recursive: true })
  writeFileSync(
    join(configDir(), 'factory.config.ts'),
    `export default { harness: 'claude-code', project: { name: 'Acme' }, adapters: { forge: { type: 'github' }, runner: { type: 'coder', template: 'acme', repo: 'https://example.com/acme.git' } } }\n`,
  )
  into = runsDir(await loadConfig(configDir()), root)
})
afterEach(() => {
  vi.useRealTimers()
  spawned().forEach(killLeft)
})

// WARNING: the timeout runs on a clock that stands still until the test moves it, so that a copy that answers has all the time it needs, on any machine.
const stopClock = () => vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })

// WARNING: a poll, as nothing tells the end of a copy inside a pass: each copy that ends clears its timer.
const copiesLeft = (count: number) =>
  heard(() => vi.getTimerCount() === count, {
    what: () => `${count} copies left, there are ${vi.getTimerCount()}`,
    subscribe: (changed) => {
      const poll = setInterval(changed, 50)
      return () => clearInterval(poll)
    },
  })

const copying = async () => {
  await written(join(dir, 'ssh-pids'))
  await written(join(dir, 'tar-pids'))
}

const FIX = (name: string) => `coder restart ${name} --yes, or coder delete ${name} --yes`

describe('the run mirror on Coder', () => {
  it('copies the workspaces whose agent is connected and ready, and reports the others with how to fix them, restarting none', async () => {
    workspace('refunds-plan', { state: 'running connected ready' })
    workspace('invoices-plan', { state: 'running disconnected ready' })
    workspace('orders-plan', { state: 'running connected off' })
    workspace('claims-plan', { state: 'running timeout ready' })
    workspace('audits-plan', { state: 'running connected shutdown_timeout' })

    const pass = await mirror()

    expect(copied('refunds')).toBe(true)
    expect(copied('invoices')).toBe(false)
    expect(reached()).toEqual(['refunds-plan'])
    expect(logged('calls')).not.toContain('restart')
    expect(pass).toEqual(
      new Map([
        ['refunds-plan', undefined],
        [
          'invoices-plan',
          `workspace invoices-plan's agent is disconnected, its runs are not copied: ${FIX('invoices-plan')}`,
        ],
        ['orders-plan', `workspace orders-plan's agent is off, its runs are not copied: ${FIX('orders-plan')}`],
        ['claims-plan', `workspace claims-plan's agent is timeout, its runs are not copied: ${FIX('claims-plan')}`],
        [
          'audits-plan',
          `workspace audits-plan's agent is shutdown_timeout, its runs are not copied: ${FIX('audits-plan')}`,
        ],
      ]),
    )
  })

  it('reports an agent whose startup script failed, and a workspace without one', async () => {
    workspace('refunds-plan', { state: 'running connected start_error' })
    workspace('invoices-plan', { state: 'running none none' })

    const pass = await mirror()

    expect(pass).toEqual(
      new Map([
        [
          'refunds-plan',
          `workspace refunds-plan's agent is start_error, its runs are not copied: ${FIX('refunds-plan')}`,
        ],
        ['invoices-plan', `workspace invoices-plan has no agent, its runs are not copied: ${FIX('invoices-plan')}`],
      ]),
    )
  })

  it('skips without a word a stopped workspace, an agent that is still connecting and one that is starting', async () => {
    workspace('refunds-plan', { state: 'stopped disconnected off' })
    workspace('invoices-plan', { state: 'running connecting created' })
    workspace('orders-plan', { state: 'running connected starting' })

    expect(await mirror()).toEqual(new Map())
    expect(reached()).toEqual([])
  })

  it('ignores a workspace that is not a feature workspace', async () => {
    workspace('refunds', { state: 'running connected ready' })

    expect(await mirror()).toEqual(new Map())
  })

  it('reads coder list once per pass', async () => {
    workspace('refunds-plan', { state: 'running connected ready' })
    workspace('invoices-plan', { state: 'running disconnected ready' })

    await mirror()

    expect(logged('calls').filter((call) => call === 'list')).toHaveLength(1)
  })

  it('still copies the other workspaces when the copy of one fails', async () => {
    workspace('refunds-plan', { state: 'running connected ready', fault: 'broken' })
    workspace('invoices-plan', { state: 'running connected ready' })

    const pass = await mirror()

    expect(copied('invoices')).toBe(true)
    expect(pass.get('invoices-plan')).toBeUndefined()
    // Warning: GNU tar adds its own complaint about the empty stream after the failed ssh, bsdtar does not.
    expect(pass.get('refunds-plan')).toMatch(
      /^workspace refunds-plan's runs were not copied: ssh: the connection closed/,
    )
  })

  it('fails a copy that exceeds the timeout, saying so', async () => {
    workspace('refunds-plan', { state: 'running connected ready', fault: 'hangs' })
    workspace('invoices-plan', { state: 'running connected ready' })

    stopClock()
    const passing = mirror({ timeout: 300 })
    await copying()
    await seen(join(into, 'invoices'), () => copied('invoices'))
    await copiesLeft(1)
    vi.advanceTimersByTime(300)
    const pass = await passing

    expect(pass.get('refunds-plan')).toBe('workspace refunds-plan did not answer within 0.3 s')
    expect(pass.get('invoices-plan')).toBeUndefined()
    expect(copied('invoices')).toBe(true)
  })

  it('leaves neither coder ssh nor tar running after a timeout', async () => {
    workspace('refunds-plan', { state: 'running connected ready', fault: 'hangs' })

    stopClock()
    const passing = mirror({ timeout: 300 })
    await copying()
    vi.advanceTimersByTime(300)
    await passing

    const pids = spawned()
    expect(pids).toHaveLength(2)
    expect(pids.filter(alive)).toEqual([])
  })

  it('kills with SIGKILL a coder ssh that ignores SIGTERM, after the kill grace', async () => {
    workspace('refunds-plan', { state: 'running connected ready', fault: 'deaf' })

    stopClock()
    const passing = mirror({ timeout: 300, killGrace: 300 })
    await copying()
    vi.advanceTimersByTime(300)
    await Promise.all(logged('tar-pids').map(Number).map(gone))
    expect(logged('ssh-pids').map(Number).filter(alive)).toHaveLength(1)
    vi.advanceTimersByTime(300)
    const pass = await passing

    expect(pass.get('refunds-plan')).toBe('workspace refunds-plan did not answer within 0.3 s')
    const pids = spawned()
    expect(pids).toHaveLength(2)
    expect(pids.filter(alive)).toEqual([])
  })

  it('stops coder ssh and reports tar when tar fails while ssh still streams', async () => {
    workspace('refunds-plan', { state: 'running connected ready', fault: 'hangs' })
    writeFileSync(join(dir, 'tar-broken'), '')

    stopClock()
    const pass = await mirror()

    expect(pass.get('refunds-plan')).toBe(
      "workspace refunds-plan's runs were not copied: tar: cannot write into the runs folder",
    )
    const pids = spawned()
    expect(logged('tar-pids')).toHaveLength(1)
    expect(pids.filter(alive)).toEqual([])
  })

  it('leaves neither coder ssh nor tar running after an abort', async () => {
    workspace('refunds-plan', { state: 'running connected ready', fault: 'deaf' })
    const aborter = new AbortController()

    const pass = mirror({ signal: aborter.signal, killGrace: 300 })
    await copying()
    aborter.abort()
    const outcomes = await pass

    expect(outcomes.get('refunds-plan')).toBe("workspace refunds-plan's runs were not copied: the viewer stopped")
    const pids = spawned()
    expect(pids.filter(alive)).toEqual([])
  })

  it('stops coder ssh and tar of a copy that starts after the viewer stopped', async () => {
    workspace('refunds-plan', { state: 'running connected ready', fault: 'deaf' })
    const aborter = new AbortController()
    aborter.abort()

    const pass = await mirror({ signal: aborter.signal, killGrace: 300 })

    expect(pass.get('refunds-plan')).toBe("workspace refunds-plan's runs were not copied: the viewer stopped")
    const pids = spawned()
    expect(pids.filter(alive)).toEqual([])
  })

  it('copies the runs of a workspace whose archive ends in more padding than tar reads', async () => {
    workspace('refunds-plan', { state: 'running connected ready', fault: 'padded' })

    expect(await mirror()).toEqual(new Map([['refunds-plan', undefined]]))
    expect(copied('refunds')).toBe(true)
  })

  it('copies the runs of a workspace whose trace grows while it is archived', async () => {
    workspace('refunds-plan', { state: 'running connected ready', fault: 'growing' })

    expect(await mirror()).toEqual(new Map([['refunds-plan', undefined]]))
    expect(copied('refunds')).toBe(true)
  })

  it('names how the copy ended when coder says nothing but its notice', async () => {
    workspace('refunds-plan', { state: 'running connected ready', fault: 'silent' })

    expect((await mirror()).get('refunds-plan')).toBe(
      "workspace refunds-plan's runs were not copied: the copy exited with code 141 (SIGPIPE)",
    )
  })

  it('names the failure of coder when tar fails on its cut stream before coder has exited', async () => {
    workspace('refunds-plan', { state: 'running connected ready', fault: 'cut' })

    expect((await mirror()).get('refunds-plan')).toBe(
      "workspace refunds-plan's runs were not copied: ssh: the connection closed",
    )
  })

  it("names tar's complaint when coder sends what is not an archive", async () => {
    workspace('refunds-plan', { state: 'running connected ready', fault: 'garbage' })

    expect((await mirror()).get('refunds-plan')).toMatch(/^workspace refunds-plan's runs were not copied: tar: /)
  })

  it("names tar's complaint when coder sends a first line too long to be a date, then copies the whole runs folder", async () => {
    workspace('refunds-plan', { state: 'running connected ready' })
    await nextSecond()
    await mirror()
    rmSync(join(into, 'refunds', 'trace.jsonl'))
    setFault('refunds-plan', 'long-line')

    expect((await mirror()).get('refunds-plan')).toMatch(/^workspace refunds-plan's runs were not copied: tar: /)
    setFault('refunds-plan', undefined)
    expect(await mirror()).toEqual(new Map([['refunds-plan', undefined]]))
    expect(copied('refunds')).toBe(true)
  })

  it('hands tar untouched an archive that no date line leads', async () => {
    workspace('refunds-plan', { state: 'running connected ready', fault: 'undated' })

    expect(await mirror()).toEqual(new Map([['refunds-plan', undefined]]))
    expect(readFileSync(join(into, 'refunds', 'trace.jsonl'), 'utf8')).toBe('refunds-plan\n')
  })

  it('copies nothing, without failing, from a workspace with no runs folder', async () => {
    workspace('refunds-plan', { state: 'running connected ready' })
    rmSync(runsOf('refunds-plan'), { recursive: true })

    expect(await mirror()).toEqual(new Map([['refunds-plan', undefined]]))
    expect(existsSync(join(into, 'refunds'))).toBe(false)
  })

  describe('a pass copies only what changed', () => {
    it('copies the whole runs folder first, then only the files that changed', async () => {
      workspace('refunds-plan', { state: 'running connected ready' })
      writeFileSync(join(runsOf('refunds-plan'), 'state.json'), '{}')
      await nextSecond()

      expect(await mirror()).toEqual(new Map([['refunds-plan', undefined]]))
      expect(readFileSync(join(into, 'refunds', 'trace.jsonl'), 'utf8')).toBe('refunds-plan\n')
      expect(readFileSync(join(into, 'refunds', 'state.json'), 'utf8')).toBe('{}')
      rmSync(join(into, 'refunds', 'state.json'))
      await nextSecond()
      writeFileSync(join(runsOf('refunds-plan'), 'trace.jsonl'), 'refunds-plan\nstarted\n')

      expect(await mirror()).toEqual(new Map([['refunds-plan', undefined]]))
      expect(readFileSync(join(into, 'refunds', 'trace.jsonl'), 'utf8')).toBe('refunds-plan\nstarted\n')
      expect(existsSync(join(into, 'refunds', 'state.json'))).toBe(false)
    })

    // Warning: the find of macOS compares whole seconds, so it misses this change. A workspace runs GNU find, on Linux.
    it.runIf(process.platform === 'linux')(
      'copies a file that changed in the second the last pass started',
      async () => {
        workspace('refunds-plan', { state: 'running connected ready' })
        await nextSecond()
        await mirror()
        appendFileSync(join(runsOf('refunds-plan'), 'trace.jsonl'), 'started\n')

        await mirror()

        expect(readFileSync(join(into, 'refunds', 'trace.jsonl'), 'utf8')).toBe('refunds-plan\nstarted\n')
      },
    )

    it("moves forward the modification time of the run's folder when only a log grew", async () => {
      workspace('refunds-plan', { state: 'running connected ready' })
      await nextSecond()
      await mirror()
      await nextSecond()
      const before = statSync(join(into, 'refunds')).mtimeMs

      appendFileSync(join(runsOf('refunds-plan'), 'trace.jsonl'), 'started\n')
      await mirror()

      expect(readFileSync(join(into, 'refunds', 'trace.jsonl'), 'utf8')).toBe('refunds-plan\nstarted\n')
      expect(statSync(join(into, 'refunds')).mtimeMs).toBeGreaterThan(before)
    })

    it("restores the modification time of the run's folder when a file is added to it", async () => {
      workspace('refunds-plan', { state: 'running connected ready' })
      await nextSecond()
      await mirror()
      await nextSecond()
      const added = new Date('2020-01-02T03:04:05Z')

      writeFileSync(join(runsOf('refunds-plan'), 'notes.md'), 'added\n')
      utimesSync(runsOf('refunds-plan'), added, added)
      await mirror()

      expect(readFileSync(join(into, 'refunds', 'notes.md'), 'utf8')).toBe('added\n')
      expect(statSync(join(into, 'refunds')).mtime).toEqual(added)
    })

    it("sends a run's folder after its files, so that the tar of macOS restores its modification time", async () => {
      workspace('refunds-plan', { state: 'running connected ready' })
      writeFileSync(join(dir, 'tar'), RECORDING_TAR)

      expect(await mirror()).toEqual(new Map([['refunds-plan', undefined]]))

      const archived = execFileSync('tar', ['-tf', join(dir, 'archive')], { encoding: 'utf8' })
      expect(archived.trim().split('\n')).toEqual(['./refunds/trace.jsonl', './refunds/', './'])
    })

    it('copies the whole runs folder after a failed pass', async () => {
      workspace('refunds-plan', { state: 'running connected ready' })
      await nextSecond()
      await mirror()
      rmSync(join(into, 'refunds', 'trace.jsonl'))
      setFault('refunds-plan', 'broken')
      expect((await mirror()).get('refunds-plan')).toMatch(/^workspace refunds-plan's runs were not copied: /)
      setFault('refunds-plan', undefined)

      expect(await mirror()).toEqual(new Map([['refunds-plan', undefined]]))
      expect(copied('refunds')).toBe(true)
    })

    it('copies the whole runs folder after a pass that did not copy the workspace', async () => {
      workspace('refunds-plan', { state: 'running connected ready' })
      await nextSecond()
      await mirror()
      rmSync(join(into, 'refunds', 'trace.jsonl'))
      setState('refunds-plan', 'running connecting created')
      expect(await mirror()).toEqual(new Map())
      setState('refunds-plan', 'running connected ready')

      expect(await mirror()).toEqual(new Map([['refunds-plan', undefined]]))
      expect(copied('refunds')).toBe(true)
    })

    it('reports a find that fails, then copies the whole runs folder', async () => {
      workspace('refunds-plan', { state: 'running connected ready' })
      await nextSecond()
      await mirror()
      rmSync(join(into, 'refunds', 'trace.jsonl'))
      setFault('refunds-plan', 'find-broken')

      expect(await mirror()).toEqual(
        new Map([['refunds-plan', "workspace refunds-plan's runs were not copied: find: cannot read the runs folder"]]),
      )
      setFault('refunds-plan', undefined)
      expect(await mirror()).toEqual(new Map([['refunds-plan', undefined]]))
      expect(copied('refunds')).toBe(true)
    })

    it('never copies a temporary file', async () => {
      workspace('refunds-plan', { state: 'running connected ready' })
      writeFileSync(join(runsOf('refunds-plan'), 'state.json.tmp'), '{}')

      expect(await mirror()).toEqual(new Map([['refunds-plan', undefined]]))
      expect(copied('refunds')).toBe(true)
      expect(existsSync(join(into, 'refunds', 'state.json.tmp'))).toBe(false)
    })

    it('copies the runs of a workspace whose temporary file is renamed during the pass', async () => {
      workspace('refunds-plan', { state: 'running connected ready', fault: 'renaming' })
      writeFileSync(join(runsOf('refunds-plan'), 'state.json.tmp'), '{}')

      expect(await mirror()).toEqual(new Map([['refunds-plan', undefined]]))
      expect(copied('refunds')).toBe(true)
    })

    it('copies the runs of a workspace whose temporary file vanishes while find walks', async () => {
      workspace('refunds-plan', { state: 'running connected ready', fault: 'vanishing' })

      expect(await mirror()).toEqual(new Map([['refunds-plan', undefined]]))
      expect(copied('refunds')).toBe(true)
    })
  })
})

describe('the copy of a feature’s workspace stopped once its run stalled', () => {
  const Run = '20261223-080000'
  const Request = {
    feature: 'refunds',
    step: 'plan',
    skill: 'plan',
    handoff: 'plan',
    attempt: 1,
    branch: 'feat/refunds',
    baseBranch: 'main',
  }
  const Stalled = [
    {
      at: '2026-12-23T08:00:00.000Z',
      type: 'run.pipeline',
      pipelineName: 'default',
      pipeline: {},
      harness: 'claude-code',
    },
    {
      at: '2026-12-23T08:00:01.000Z',
      type: 'step.start',
      where: 'refunds-plan',
      attemptId: 'refunds-plan/01-plan-1',
      supervisor: 'none',
      step: 'plan',
      attempt: 1,
      request: Request,
    },
    {
      at: '2026-12-23T08:01:00.000Z',
      type: 'step.end',
      where: 'refunds-plan',
      step: 'plan',
      attempt: 1,
      request: Request,
      outcome: { result: 'blocked', error: 'stuck', openQuestions: [] },
    },
    { at: '2026-12-23T08:01:01.000Z', type: 'state', actor: 'feature', paths: 'plan.waiting' },
    {
      at: '2026-12-23T08:01:02.000Z',
      type: 'run.end',
      status: 'stalled',
      waiting: ['the feature: plan waiting for a retry: stuck'],
      done: [],
    },
  ]

  const stalledRun = (name: string) => {
    const run = join(dir, 'workspaces', name, 'work', relative(root, into), Run)
    mkdirSync(run, { recursive: true })
    writeFileSync(
      join(run, 'run.json'),
      JSON.stringify({ feature: 'refunds', command: 'run', pid: 1, startedAt: '2026-12-23T08:00:00.000Z' }),
    )
    writeFileSync(join(run, 'events.jsonl'), `${Stalled.map((line) => JSON.stringify(line)).join('\n')}\n`)
  }

  it('keeps the last copy, which holds the run’s end, and lists the run stalled with the step it waits on', async () => {
    workspace('refunds-plan', { state: 'running connected ready' })
    stalledRun('refunds-plan')
    await mirror()
    setState('refunds-plan', 'stopped disconnected off')

    expect(await mirror()).toEqual(new Map())

    expect(readFileSync(join(into, Run, 'events.jsonl'), 'utf8')).toContain('"type":"run.end","status":"stalled"')
    expect(await createRunList(jsonlTelemetry(into)).runs()).toEqual([
      expect.objectContaining({
        id: Run,
        feature: 'refunds',
        status: 'stalled',
        steps: [expect.objectContaining({ step: 'plan', status: 'blocked' })],
        actors: [expect.objectContaining({ actor: 'feature', paths: ['plan.waiting'] })],
      }),
    ])
  })
})
