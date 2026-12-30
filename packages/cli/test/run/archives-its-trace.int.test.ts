import { chmodSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { parseTraceLine } from '@bernard/contracts/record/trace'
import { describe, expect, it } from 'vitest'
import { refusingCoder } from '#cli-test/helpers/fakes/coder.ts'
import { cliProject } from '#cli-test/helpers/projects/cli-project.ts'

const CONFIG = {
  config: `export default {
  harness: 'claude-code',
  project: { name: 'Acme' },
  adapters: { forge: { type: 'github' }, runner: { type: 'local' }, telemetry: { type: 'branch' } },
  defaultPipeline: 'main',
}
`,
  pipelines: `export default { pipelines: {
  main: {
    upstream: { start: 'plan', steps: { plan: { prompt: 'plan', onPass: 'tickets' }, tickets: { prompt: 'tickets', onPass: 'DELIVER' } } },
    downstream: { start: 'report', steps: { report: { prompt: 'report', onPass: 'DONE' } } }, delivery: { graphs: { ticket: { start: 'build', steps: { build: { prompt: 'build', onPass: 'review' }, review: { gate: true, onPass: 'ticket-report' }, 'ticket-report': { segment: 'ticket-report', exits: { reported: 'DONE' } } } } } },
  },
} }
`,
}

const BRANCH = 'bernard/runs'

describe('a run archives its trace', () => {
  it('on the runs branch of the remote when it stalls, with no attempt log', async ({ onTestFinished }) => {
    const project = cliProject(CONFIG, onTestFinished)
    const origin = join(project.root, 'origin.git')

    const { status, output } = await project.bernard(['run', 'invoices', '--foreground'])

    expect(status, output).toBe(1)
    const git = (...args: string[]) => project.git('-C', origin, ...args)
    const files = git('ls-tree', '-r', '--name-only', BRANCH).split('\n')
    const [run = ''] = files[0]?.split('/') ?? []
    expect(files).toEqual([
      `${run}/events.jsonl`,
      `${run}/machines.json`,
      `${run}/run.json`,
      `${run}/snapshots/feature.json`,
      expect.stringMatching(/^[^/]+\/snapshots\/ticket-01\.json$/),
    ])
    const trace = git('show', `${BRANCH}:${run}/events.jsonl`).split('\n')
    expect(parseTraceLine(trace.at(-1) ?? '')).toMatchObject({ type: 'run.end', status: 'stalled' })
    expect(git('log', '-1', '--format=%s', BRANCH)).toBe(`run ${run}: invoices stalled`)
  })

  it('when it fails, before it closes', async ({ onTestFinished }) => {
    const project = cliProject(CONFIG, onTestFinished)
    const origin = join(project.root, 'origin.git')

    const { status, output } = await project.bernard(['resume', 'invoices', '--foreground'])

    expect(status, output).not.toBe(0)
    const [file = ''] = project.git('-C', origin, 'ls-tree', '-r', '--name-only', BRANCH).split('\n')
    const trace = project.git('-C', origin, 'show', `${BRANCH}:${file.split('/')[0]}/events.jsonl`).split('\n')
    expect(parseTraceLine(trace.at(-1) ?? '')).toMatchObject({ type: 'run.end', status: 'failed' })
  })

  it('when its preparation fails, before its session is assembled', async ({ onTestFinished }) => {
    const project = cliProject(
      {
        ...CONFIG,
        config: CONFIG.config.replace("{ type: 'local' }", "{ type: 'coder', template: 'bernard', repo: 'none' }"),
      },
      onTestFinished,
    )
    refusingCoder(project.claude.bin)
    const origin = join(project.root, 'origin.git')

    const { status, output } = await project.bernard(['run', 'invoices', '--foreground'])

    expect(status, output).not.toBe(0)
    const [file = ''] = project.git('-C', origin, 'ls-tree', '-r', '--name-only', BRANCH).split('\n')
    const trace = project.git('-C', origin, 'show', `${BRANCH}:${file.split('/')[0]}/events.jsonl`).split('\n')
    expect(parseTraceLine(trace.at(-1) ?? '')).toMatchObject({ type: 'run.end', status: 'failed' })
  })

  it('when the login of its harness fails, before its session is assembled', async ({ onTestFinished }) => {
    const project = cliProject(CONFIG, onTestFinished)
    const origin = join(project.root, 'origin.git')

    const { status, output } = await project.bernard(['run', 'invoices', '--foreground'], {
      CLAUDE_CODE_USE_VERTEX: '1',
      ANTHROPIC_VERTEX_PROJECT_ID: '',
    })

    expect(status, output).not.toBe(0)
    const [file = ''] = project.git('-C', origin, 'ls-tree', '-r', '--name-only', BRANCH).split('\n')
    const trace = project.git('-C', origin, 'show', `${BRANCH}:${file.split('/')[0]}/events.jsonl`).split('\n')
    expect(parseTraceLine(trace.at(-1) ?? '')).toMatchObject({ type: 'run.end', status: 'failed' })
  })

  it('says a warning when the remote refuses the archive, and ends with its own exit code', async ({
    onTestFinished,
  }) => {
    const project = cliProject(CONFIG, onTestFinished)
    const hook = join(project.root, 'origin.git/hooks/pre-receive')
    writeFileSync(
      hook,
      `#!/bin/sh\nwhile read old new ref; do [ "$ref" = refs/heads/${BRANCH} ] && exit 1; done\nexit 0\n`,
    )
    chmodSync(hook, 0o755)

    const { status, output } = await project.bernard(['run', 'invoices', '--foreground'])

    expect(status, output).toBe(1)
    expect(output).toContain(`the run's trace is not archived on ${BRANCH}`)
  })
})
