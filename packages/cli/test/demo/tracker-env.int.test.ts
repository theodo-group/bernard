import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { chmodSync, cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { tempFolder } from '@bernard/testing/temp-folder'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { exec } from '#cli/processes/process.ts'
import { listening } from '#cli-test/helpers/fakes/demo-stubs.ts'

const SCRIPTS = join(import.meta.dirname, '../../../../demo/scripts')
const VARIABLES = /^(JIRA_|GITHUB_|GH_TOKEN|ASANA_)/

let demo: string

beforeEach(() => {
  demo = join(tempFolder('tracker-env-'), 'demo')
  cpSync(SCRIPTS, join(demo, 'scripts'), { recursive: true })
})

afterEach(async () => {
  await bash('for pidfile in .state/*-stub.pid; do [ -e "$pidfile" ] && kill "$(cat "$pidfile")"; done; true')
  rmSync(join(demo, '..'), { recursive: true, force: true })
})

const overlay = () => join(demo, '.state/app/.factory')

function appWith(line: string) {
  const bin = join(overlay(), 'node_modules/.bin')
  mkdirSync(bin, { recursive: true })
  writeFileSync(join(overlay(), 'factory.config.ts'), `export default {\n  ${line}\n}\n`)
  writeFileSync(
    join(bin, 'bernard'),
    [
      '#!/usr/bin/env bash',
      'echo "args: $*"',
      'env | sort',
      'url="$JIRA_BASE_URL$GITHUB_API_URL$ASANA_API_URL"',
      '[ -z "$url" ] || curl -fsS "$url/__issues" "$url/__tasks" -o /dev/null -w "stub: %{http_code}\\n" 2>/dev/null || true',
    ].join('\n'),
  )
  chmodSync(join(bin, 'bernard'), 0o755)
}

const bash = (script: string, env: Record<string, string> = {}) =>
  exec('bash', {
    args: ['-c', script],
    cwd: demo,
    // biome-ignore lint/style/noProcessEnv: the scripts find node, curl and openssl on the machine's PATH
    env: { PATH: process.env.PATH ?? '', HOME: demo, ...env },
  })

const variablesIn = (stdout: string) =>
  Object.fromEntries(
    stdout
      .split('\n')
      .filter((line) => VARIABLES.test(line))
      .map((line) => [line.slice(0, line.indexOf('=')), line.slice(line.indexOf('=') + 1)]),
  )

const exported = async (tracker: string) =>
  variablesIn(
    (
      await bash(
        `set -euo pipefail; source scripts/env.sh; source scripts/tracker-env.sh; export_tracker_env ${tracker}; env | sort`,
        { GITHUB_TRACKER_REPO: 'theodo-group/bernard', GITHUB_TRACKER_PROJECT: 'theodo-group/1' },
      )
    ).stdout,
  )

const token = (file: string) => readFileSync(join(demo, '.state', file), 'utf8').trim()

describe('the tracker variables of the demo', () => {
  it('exports the Jira stub variables, with a token made at the first use, and unsets GITHUB_TRACKER_*', async () => {
    expect(await exported('jira')).toEqual({
      JIRA_BASE_URL: 'http://127.0.0.1:7091',
      JIRA_EMAIL: 'demo@factory-demo.local',
      JIRA_PROJECT: 'EXP',
      JIRA_API_TOKEN: token('jira-token'),
    })
    expect(token('jira-token')).toMatch(/^[0-9a-f]{32}$/)
  })

  it('exports the GitHub stub variables in place of those of the shell', async () => {
    expect(await exported('github')).toEqual({
      GITHUB_TRACKER_REPO: 'acme/app',
      GITHUB_TRACKER_PROJECT: 'acme/1',
      GITHUB_API_URL: 'http://127.0.0.1:7092',
      GH_TOKEN: token('github-token'),
    })
  })

  it('exports the Asana stub variables, and unsets GITHUB_TRACKER_*', async () => {
    expect(await exported('asana')).toEqual({
      ASANA_API_URL: 'http://127.0.0.1:7093',
      ASANA_PROJECT: '1200000000000001',
      ASANA_TOKEN: token('asana-token'),
    })
  })

  it('keeps the token made by an earlier use', async () => {
    mkdirSync(join(demo, '.state'), { recursive: true })
    writeFileSync(join(demo, '.state/jira-token'), 'kept\n')

    expect((await exported('jira')).JIRA_API_TOKEN).toBe('kept')
  })

  it('exports no tracker variable without a tracker, and unsets GITHUB_TRACKER_*', async () => {
    expect(await exported('')).toEqual({})
  })

  it.each([
    ["tracker: { type: 'jira', statuses: {} },", 'jira'],
    ["tracker: { type: 'github', statuses: {} },", 'github'],
    ["tracker: { type: 'asana', statuses: {} },", 'asana'],
    ["runner: { type: 'local' },", ''],
  ])('reads the tracker of a config holding %s', async (line, tracker) => {
    appWith(line)

    const read = await bash('source scripts/env.sh; source scripts/tracker-env.sh; tracker_of_config "$CONFIG"', {
      CONFIG: join(overlay(), 'factory.config.ts'),
    })

    expect(read.stdout.trim()).toBe(tracker)
  })
})

describe('pnpm demo:viewer', () => {
  it("starts the stub of the app's tracker and gives bernard view its variables, and leaves the stub serving", async () => {
    appWith("tracker: { type: 'github', statuses: {} },")

    const viewed = await bash('scripts/viewer.sh --port 4399', { GITHUB_TRACKER_REPO: 'theodo-group/bernard' })

    expect(viewed.code).toBe(0)
    expect(viewed.stdout).toContain(`args: view --cwd ${join(demo, '.state/app')} --port 4399`)
    expect(variablesIn(viewed.stdout)).toEqual({
      GITHUB_TRACKER_REPO: 'acme/app',
      GITHUB_TRACKER_PROJECT: 'acme/1',
      GITHUB_API_URL: 'http://127.0.0.1:7092',
      GH_TOKEN: token('github-token'),
    })
    expect(viewed.stdout).toContain('stub: 200')
    expect((await fetch('http://127.0.0.1:7092/__issues')).status).toBe(200)
  })

  it("reuses a stub that already serves, such as the replay's, and keeps it serving after bernard view", async () => {
    appWith("tracker: { type: 'github', statuses: {} },")
    mkdirSync(join(demo, '.state'), { recursive: true })
    writeFileSync(join(demo, '.state/github-token'), 'replayed\n')
    const replays = spawn(process.execPath, [join(SCRIPTS, 'stubs/github-stub.mjs')], {
      // biome-ignore lint/style/noProcessEnv: the stub runs on the machine's PATH
      env: { PATH: process.env.PATH, GH_TOKEN: 'replayed', GITHUB_STUB_STATE: join(demo, 'replayed.json') },
      stdio: ['ignore', 'pipe', 'pipe'],
    })
    try {
      await listening(replays)

      const viewed = await bash('scripts/viewer.sh')

      expect(viewed.code).toBe(0)
      expect(existsSync(join(demo, '.state/github-stub.pid'))).toBe(false)
      expect(variablesIn(viewed.stdout).GH_TOKEN).toBe('replayed')
      expect(viewed.stdout).toContain('stub: 200')
      expect((await fetch('http://127.0.0.1:7092/__issues')).status).toBe(200)
    } finally {
      replays.kill()
    }
  })

  it('serves bernard view as before without a tracker: no tracker variable, GITHUB_TRACKER_* unset, no stub', async () => {
    appWith("runner: { type: 'local' },")

    const viewed = await bash('scripts/viewer.sh', {
      GITHUB_TRACKER_REPO: 'theodo-group/bernard',
      GITHUB_TRACKER_PROJECT: 'theodo-group/1',
    })

    expect(viewed.code).toBe(0)
    expect(viewed.stdout).toContain(`args: view --cwd ${join(demo, '.state/app')}`)
    expect(variablesIn(viewed.stdout)).toEqual({})
    expect(viewed.stdout).not.toContain('stub:')
  })

  it('refuses to serve before a replay installed bernard in the app', async () => {
    const viewed = await bash('scripts/viewer.sh')

    expect(viewed.code).toBe(1)
    expect(viewed.stderr).toContain('no app to follow')
  })
})

describe('stopping the stub of a tracker', () => {
  const stopping = (tracker: string) =>
    `source scripts/env.sh; source scripts/tracker-env.sh; export_tracker_env ${tracker}; stop_tracker_stub ${tracker}`

  it('stops the stub it started and removes its pidfile', async () => {
    const stopped = await bash(
      `source scripts/env.sh; source scripts/tracker-env.sh; export_tracker_env github; start_tracker_stub github; stop_tracker_stub github; echo "status: $?"`,
    )

    expect(stopped.stdout).toContain('status: 0')
    expect(existsSync(join(demo, '.state/github-stub.pid'))).toBe(false)
    await expect(fetch('http://127.0.0.1:7092/__issues')).rejects.toThrow()
  })

  it('leaves alive a process that took the PID of a stale pidfile, and removes the pidfile', async () => {
    mkdirSync(join(demo, '.state'), { recursive: true })
    const bystander = spawn('cat', { stdio: ['pipe', 'ignore', 'ignore'] })
    const exited = once(bystander, 'exit')
    try {
      writeFileSync(join(demo, '.state/github-stub.pid'), `${bystander.pid}\n`)

      const stopped = await bash(`${stopping('github')}; echo "status: $?"`)

      expect(stopped.stdout).toContain('status: 0')
      expect(existsSync(join(demo, '.state/github-stub.pid'))).toBe(false)
      expect(bystander.exitCode).toBeNull()
      expect(() => process.kill(Number(bystander.pid), 0)).not.toThrow()
      bystander.stdin.end()
      expect(await exited).toEqual([0, null])
    } finally {
      bystander.kill()
    }
  })

  it('refuses, returning 1, when a stub the demo did not start still serves', async () => {
    const outsider = spawn(process.execPath, [join(SCRIPTS, 'stubs/github-stub.mjs')], {
      // biome-ignore lint/style/noProcessEnv: the stub runs on the machine's PATH
      env: { PATH: process.env.PATH, GH_TOKEN: 'outsider', GITHUB_STUB_STATE: join(demo, 'outsider.json') },
      stdio: ['ignore', 'pipe', 'pipe'],
    })
    try {
      await listening(outsider)

      const stopped = await bash(`${stopping('github')}; echo "status: $?"`)

      expect(stopped.stdout).toContain('status: 1')
      expect((await fetch('http://127.0.0.1:7092/__issues')).status).toBe(200)
    } finally {
      outsider.kill()
    }
  })
})
