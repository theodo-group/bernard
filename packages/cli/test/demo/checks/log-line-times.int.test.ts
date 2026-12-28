import { spawnSync } from 'node:child_process'
import { mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { tempFolder } from '@bernard/testing/temp-folder'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

const SCRIPT = join(import.meta.dirname, '../../../../../demo/scripts/checks/log-times.mjs')

let dir: string

const checkLogTimes = (name: string, files: Record<string, string>) => {
  const folder = join(dir, name)
  mkdirSync(join(folder, 'attempts', 'ticket-01'), { recursive: true })
  for (const [file, content] of Object.entries(files)) {
    writeFileSync(join(folder, 'attempts', 'ticket-01', file), content)
  }
  return spawnSync('node', [SCRIPT, folder], { encoding: 'utf8' })
}

beforeAll(() => {
  dir = tempFolder('demo-log-times-')
})
afterAll(() => {
  rmSync(dir, { recursive: true, force: true })
})

describe("the replay's check of the attempt logs' line times", () => {
  it('accepts stamped logs beside a raw output with no stamp', () => {
    const result = checkLogTimes('good', {
      'implement-1.log': '2026-11-04T09:23:12.000Z I read the plan\n2026-11-04T09:23:57.000Z → Bash#b1 pnpm test\n',
      'implement-1.jsonl': '{"type":"assistant"}\n',
    })
    expect(result.status).toBe(0)
    expect(result.stdout).toContain('every line stamped')
  })

  it('refuses a log line with no time', () => {
    const result = checkLogTimes('unstamped', {
      'implement-1.log': '2026-11-04T09:23:12.000Z I read the plan\n→ Bash#b1 pnpm test\n',
    })
    expect(result.status).toBe(1)
    expect(result.stderr).toContain('implement-1.log:2: a log line with no time')
  })

  it('refuses a raw output line with a time', () => {
    const result = checkLogTimes('stamped-output', {
      'implement-1.log': '2026-11-04T09:23:12.000Z I read the plan\n',
      'implement-1.jsonl': '2026-11-04T09:23:12.000Z {"type":"assistant"}\n',
    })
    expect(result.status).toBe(1)
    expect(result.stderr).toContain('implement-1.jsonl:1: a raw output line with a time')
  })

  it('refuses a run with no attempt log', () => {
    const result = checkLogTimes('empty', { 'implement-1.jsonl': '{"type":"assistant"}\n' })
    expect(result.status).toBe(1)
    expect(result.stderr).toContain('no attempt log in the run')
  })

  it('asks for the run directory', () => {
    const result = spawnSync('node', [SCRIPT], { encoding: 'utf8' })
    expect(result.status).toBe(2)
    expect(result.stderr).toContain('usage: log-times.mjs')
  })
})
