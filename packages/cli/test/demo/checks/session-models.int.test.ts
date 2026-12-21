import { execFileSync, spawnSync } from 'node:child_process'
import { chmodSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

const SCRIPT = join(import.meta.dirname, '../../../../../demo/scripts/models.mjs')
const FEATURE = 'expense-reports'

let dir: string

interface ResultLine {
  record: string
  step: string
  model?: string
  tier?: string
}

interface Replay {
  results: ResultLine[]
  digest: object
}

const events = [
  { type: 'step.start', step: 'plan', attempt: 1, request: { handoff: 'plan' } },
  { type: 'step.start', ticket: '01', step: 'implement', attempt: 1, request: { handoff: 'implement' } },
  { type: 'step.start', ticket: '01', step: 'validate', attempt: 1, request: { handoff: 'validate' }, tier: 'fast' },
  { type: 'step.start', ticket: '01', step: 'lint', attempt: 1, request: {} },
]

const git = (cwd: string, ...args: string[]) => execFileSync('git', ['-C', cwd, ...args], { encoding: 'utf8' })

const checkModels = (name: string, { results, digest }: Replay) => {
  const run = join(dir, name, 'run')
  mkdirSync(run, { recursive: true })
  writeFileSync(join(run, 'run.json'), JSON.stringify({ feature: FEATURE, command: 'run' }))
  writeFileSync(join(run, 'events.jsonl'), `${events.map((event) => JSON.stringify(event)).join('\n')}\n`)

  const records = join(dir, name, 'records')
  for (const [record, lines] of Object.entries(Object.groupBy(results, (line) => line.record))) {
    const folder = join(records, 'docs', 'features', FEATURE, '.pipeline', record)
    mkdirSync(folder, { recursive: true })
    const log = (lines ?? [])
      .map(({ record: _, ...line }) =>
        JSON.stringify({ kind: 'result', attempt: 1, outcome: { result: 'passed', openQuestions: [] }, ...line }),
      )
      .join('\n')
    writeFileSync(join(folder, 'log.jsonl'), `${log}\n`)
  }
  git(records, 'init', '-q', '-b', 'bernard/records')
  git(records, 'add', '-A')
  git(records, '-c', 'user.name=Demo', '-c', 'user.email=demo@example.com', 'commit', '-qm', 'records')
  const remote = join(dir, name, 'app.git')
  execFileSync('git', ['clone', '-q', '--bare', records, remote])

  const checkout = join(dir, name, 'app')
  const bin = join(checkout, '.factory', 'node_modules', '.bin')
  mkdirSync(bin, { recursive: true })
  writeFileSync(join(checkout, 'digest.json'), JSON.stringify(digest))
  writeFileSync(join(bin, 'bernard'), `#!/bin/sh\ncat "${join(checkout, 'digest.json')}"\n`)
  chmodSync(join(bin, 'bernard'), 0o755)

  return spawnSync('node', [SCRIPT, run, remote, checkout], { encoding: 'utf8' })
}

const everyModel: ResultLine[] = [
  { record: 'feature', step: 'plan', model: 'claude-opus-4-5' },
  { record: '01', step: 'implement', model: 'claude-opus-4-5' },
  { record: '01', step: 'validate', model: 'claude-haiku-4-5', tier: 'fast' },
  { record: '01', step: 'lint' },
]

beforeAll(() => {
  dir = mkdtempSync(join(tmpdir(), 'demo-models-'))
})
afterAll(() => {
  rmSync(dir, { recursive: true, force: true })
})

describe("the replay's check of the agent steps' models", () => {
  it("accepts a run where each agent step's result line carries a model, and prints its tier", () => {
    const check = checkModels('good', { results: everyModel, digest: { features: [], steps: [] } })
    expect(check.stderr).toBe('')
    expect(check.status).toBe(0)
    expect(check.stdout).toContain('01:validate: models claude-haiku-4-5, tier fast')
    expect(check.stdout).toContain('feature:plan: models claude-opus-4-5, tier -')
    expect(check.stdout).toContain(`the digest leaves ${FEATURE} out`)
  })

  it('leaves out the result line of a command step with no model', () => {
    const check = checkModels('command', { results: everyModel, digest: { features: [], steps: [] } })
    expect(check.status).toBe(0)
    expect(check.stdout).not.toContain('lint')
  })

  it("refuses a run where an agent step's result line has no model", () => {
    const results = [...everyModel.slice(0, 1), { record: '01', step: 'implement' }, ...everyModel.slice(2)]
    const check = checkModels('no-model', { results, digest: { features: [], steps: [] } })
    expect(check.status).toBe(1)
    expect(check.stderr).toContain('01: implement #1 has a result line with no model')
  })

  it('refuses a run with no result line of an agent step', () => {
    const check = checkModels('no-result', {
      results: [{ record: '01', step: 'lint' }],
      digest: { features: [], steps: [] },
    })
    expect(check.status).toBe(1)
    expect(check.stderr).toContain(`no result line of an agent step on bernard/records for ${FEATURE}`)
  })

  it("prints the digest's models, tiers and withoutModel of each agent step when it lists the feature", () => {
    const digest = {
      features: [FEATURE],
      steps: [
        { step: 'validate', models: ['claude-haiku-4-5'], tiers: ['fast'], withoutModel: 0 },
        { step: 'implement', models: ['claude-opus-4-5'], tiers: [], withoutModel: 1 },
        { step: 'lint', models: [], tiers: [], withoutModel: 1 },
      ],
    }
    const check = checkModels('digest', { results: everyModel, digest })
    expect(check.status).toBe(0)
    expect(check.stdout).toContain('digest validate: models claude-haiku-4-5, tiers fast, 0 without model')
    expect(check.stdout).toContain('digest implement: models claude-opus-4-5, tiers -, 1 without model')
    expect(check.stdout).not.toContain('digest lint')
  })

  it('refuses a digest that lists an agent step with no model', () => {
    const digest = { features: [FEATURE], steps: [{ step: 'implement', models: [], tiers: [], withoutModel: 1 }] }
    const check = checkModels('digest-no-model', { results: everyModel, digest })
    expect(check.status).toBe(1)
    expect(check.stderr).toContain('the digest lists no model for implement')
  })

  it('asks for the run directory, the remote and the checkout', () => {
    const check = spawnSync('node', [SCRIPT], { encoding: 'utf8' })
    expect(check.status).toBe(2)
    expect(check.stderr).toContain('usage: models.mjs <run directory> <remote git dir> <app checkout>')
  })
})
