import { readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { tempFolder } from '@bernard/testing/temp-folder'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { type ScratchProject, scratchProject } from '#cli-test/helpers/projects/scratch-project.ts'
import { CONFIG, mergedProject, plain } from '#cli-test/helpers/records/merged-records.ts'
import { bernardCli } from '#cli-test/helpers/runs/bernard-cli.ts'

const REQUEST = {
  feature: 'optimise-2026-11-17',
  step: 'scope',
  attempt: 1,
  branch: 'main',
  baseBranch: 'main',
  command: 'bernard optimise scope',
  timeout: 60000,
}

describe('optimise scope with merged records', () => {
  let scratch: ScratchProject
  let handoffs: string
  // WARNING: building the records spawns dozens of git processes, too slow for the default timeout.
  beforeAll(async () => {
    scratch = await mergedProject({
      beta: { script: { pipeline: plain } },
      alpha: { script: { pipeline: plain } },
      analysed: {
        script: { pipeline: plain },
        files: { 'optimise.json': JSON.stringify({ analysedAt: '2026-10-01T00:00:00.000Z', causes: [] }) },
      },
      live: { script: { pipeline: plain, steps: { '01:implement': ['hang'] } } },
    })
    handoffs = tempFolder('factory-handoff-')
    writeFileSync(join(handoffs, 'request.json'), JSON.stringify(REQUEST))
  }, 120_000)

  afterAll(() => {
    scratch.remove()
    rmSync(handoffs, { recursive: true, force: true })
  })

  it('lists the finished features not yet analysed, and no analysed or in-flight one', async () => {
    const env = {
      BERNARD_REQUEST: join(handoffs, 'request.json'),
      BERNARD_HANDOFF_DIR: join(handoffs, 'out'),
    }
    const { status, output } = await bernardCli(scratch.cwd, env).bernard(['optimise', 'scope'], env)
    expect(status, output).toBe(0)
    const plan = readFileSync(join(scratch.cwd, 'docs/features/optimise-2026-11-17/plan.md'), 'utf8')
    const listed = plan.split('\n').filter((line) => line.startsWith('- '))
    expect(listed).toEqual(['- `docs/features/alpha/`', '- `docs/features/beta/`'])
  })
})

describe.concurrent('optimise scope and tickets', () => {
  let scratch: ScratchProject
  let handoffs: string
  let env: Record<string, string>
  const run = (args: string[]) => bernardCli(scratch.cwd, env).bernard(args, env)

  beforeAll(() => {
    scratch = scratchProject({ config: CONFIG })
    handoffs = tempFolder('factory-handoff-')
    const request = join(handoffs, 'request.json')
    writeFileSync(request, JSON.stringify(REQUEST))
    env = { BERNARD_REQUEST: request, BERNARD_HANDOFF_DIR: join(handoffs, 'out') }
  })

  afterAll(() => {
    scratch.remove()
    rmSync(handoffs, { recursive: true, force: true })
  })

  it('writes the plan of the feature, with no feature to analyse when the remote holds no record', async () => {
    const { status, output } = await run(['optimise', 'scope'])
    expect(status, output).toBe(0)
    const plan = readFileSync(join(scratch.cwd, 'docs/features/optimise-2026-11-17/plan.md'), 'utf8')
    expect(plan).toContain('No feature to analyse')
  })

  it('writes ticket 01 on the graph optimise and hands it off', async () => {
    const { status, output } = await run(['optimise', 'tickets'])
    expect(status, output).toBe(0)
    expect(readdirSync(join(scratch.cwd, 'docs/features/optimise-2026-11-17/tickets'))).toEqual([
      '01-analyse-the-records.md',
    ])
    const ticket = readFileSync(
      join(scratch.cwd, 'docs/features/optimise-2026-11-17/tickets/01-analyse-the-records.md'),
      'utf8',
    )
    expect(ticket.split('\n')[0]).toBe('# 01 - Analyse the records and improve the overlay')
    expect(ticket).toContain('The features listed in `docs/features/optimise-2026-11-17/plan.md`')
    const answer = JSON.parse(readFileSync(join(handoffs, 'out/result.json'), 'utf8'))
    expect(answer).toEqual({
      handoff: {
        tickets: [{ id: '01', title: 'Analyse the records and improve the overlay', dependsOn: [], graph: 'optimise' }],
      },
    })
  })

  it('refuses to run outside a command step', async () => {
    const { status, output } = await bernardCli(scratch.cwd, {}).bernard(['optimise', 'scope'])
    expect(status).toBe(2)
    expect(output).toContain(
      '✗ bernard optimise scope runs as a command step of the optimise pipeline: $BERNARD_REQUEST is not set',
    )
  })

  it('writes the tickets and exits 0 when no handoff directory is set', async () => {
    const alone = tempFolder('factory-request-')
    const request = join(alone, 'request.json')
    writeFileSync(request, JSON.stringify(REQUEST))
    const only = { BERNARD_REQUEST: request }
    const { status, output } = await bernardCli(scratch.cwd, only).bernard(['optimise', 'tickets'], only)
    expect(status, output).toBe(0)
    expect(output).toContain('✓ ticket 01 written')
    rmSync(alone, { recursive: true, force: true })
  })
})
