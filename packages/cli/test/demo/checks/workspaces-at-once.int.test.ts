import { spawnSync } from 'node:child_process'
import { rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { tempFolder } from '@bernard/testing/temp-folder'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

const SCRIPT = join(import.meta.dirname, '../../../../../demo/scripts/checks/workspaces-at-once.mjs')
const LIMIT = '3'

let dir: string

const checkWorkspaces = (name: string, { lines, limit = LIMIT }: { lines: string[]; limit?: string }) => {
  const recording = join(dir, name)
  writeFileSync(recording, lines.map((line) => `${line}\n`).join(''))
  return spawnSync('node', [SCRIPT, recording, limit], { encoding: 'utf8' })
}

const WITHIN = [
  '1000 start invoices',
  '1100 start invoices-01',
  '1200 start invoices-02',
  '5100 end invoices-01',
  '5100 start invoices-03',
  '5200 end invoices-02',
  '9100 end invoices-03',
  '9200 end invoices',
]

beforeAll(() => {
  dir = tempFolder('demo-workspaces-at-once-')
})
afterAll(() => {
  rmSync(dir, { recursive: true, force: true })
})

describe("the queue demo's check of the workspaces that ran at once", () => {
  it('accepts a run that reached the limit and never went over it', () => {
    const result = checkWorkspaces('within', { lines: WITHIN })

    expect(result.status).toBe(0)
    expect(result.stdout).toContain('✓ at most 3 workspaces ran at once, within the limit of 3')
  })

  it('refuses a recorded overrun, naming the workspaces that ran at once', () => {
    const result = checkWorkspaces('overrun', {
      lines: [
        '1000 start invoices',
        '1100 start invoices-01',
        '1200 start invoices-02',
        '1300 start invoices-03',
        '5100 end invoices-01',
        '5200 end invoices-02',
        '5300 end invoices-03',
        '9200 end invoices',
      ],
    })

    expect(result.status).toBe(1)
    expect(result.stderr).toContain(
      '✗ 4 workspaces ran at once at 1970-01-01T00:00:01.300Z, over the limit of 3: invoices, invoices-01, invoices-02, invoices-03',
    )
  })

  it('refuses an overrun recorded out of order', () => {
    const result = checkWorkspaces('out-of-order', {
      lines: [
        '1300 start invoices-03',
        '5300 end invoices-03',
        '1000 start invoices',
        '1100 start invoices-01',
        '1200 start invoices-02',
        '5100 end invoices-01',
      ],
    })

    expect(result.status).toBe(1)
    expect(result.stderr).toContain('✗ 4 workspaces ran at once at 1970-01-01T00:00:01.300Z')
  })

  it('counts a workspace that ends in the millisecond another starts as freeing its slot first', () => {
    const result = checkWorkspaces('same-millisecond', {
      lines: [
        '1000 start invoices',
        '1100 start invoices-01',
        '1200 start invoices-02',
        '5100 start invoices-03',
        '5100 end invoices-01',
      ],
    })

    expect(result.status).toBe(0)
    expect(result.stdout).toContain('at most 3 workspaces ran at once')
  })

  it('refuses a recording with no workspace', () => {
    const result = checkWorkspaces('empty', { lines: [] })

    expect(result.status).toBe(1)
    expect(result.stderr).toContain('✗ no workspace in the recording')
  })

  it('refuses a line it cannot read', () => {
    const result = checkWorkspaces('unreadable', { lines: ['1000 start invoices', 'started invoices-01'] })

    expect(result.status).toBe(1)
    expect(result.stderr).toContain(':2: not `<epoch ms> start|end <workspace>`: started invoices-01')
  })

  it('asks for the recording and the limit when they are missing', () => {
    const result = spawnSync('node', [SCRIPT], { encoding: 'utf8' })

    expect(result.status).toBe(2)
    expect(result.stderr).toContain('usage: workspaces-at-once.mjs')
  })

  it('refuses a limit below 1', () => {
    expect(checkWorkspaces('limit-zero', { lines: WITHIN, limit: '0' }).status).toBe(2)
  })

  it('refuses a limit that is not a whole number', () => {
    expect(checkWorkspaces('limit-not-a-number', { lines: WITHIN, limit: 'three' }).status).toBe(2)
  })
})
