import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { cliProject } from '#cli-test/helpers/projects/cli-project.ts'

const SHOTS = { branch: 'assets/invoices', folder: '01', files: ['01/home.png'] }
const COPY = 'docs/features/invoices/.pipeline/01/screenshots-1/handoff.json'

const config = `export default {
  harness: 'claude-code',
  project: { name: 'Acme' },
  adapters: { forge: { type: 'github' }, runner: { type: 'local' } },
  defaultPipeline: 'main',
}
`

const screenshots = `printf '%s' '${JSON.stringify({ handoff: SHOTS })}' > "$BERNARD_HANDOFF_DIR/result.json"`

const pipelines = `export default { pipelines: {
  main: {
    upstream: { start: 'tickets', steps: { tickets: { prompt: 'tickets', onPass: 'DELIVER' } } },
    delivery: {
      graphs: { ticket: { start: 'screenshots', steps: {
        screenshots: { command: ${JSON.stringify(screenshots)}, onPass: 'ticket-report' },
        'ticket-report': { segment: 'ticket-report', exits: { reported: 'DONE' } },
      } } },
    },
    downstream: { start: 'describe', steps: {
      describe: { prompt: 'describe', onPass: 'review' },
      review: { gate: true, onPass: 'report' },
      report: { prompt: 'report', onPass: 'DONE' },
    } },
  },
} }
`

describe('the describe step of a feature', () => {
  it('reads the screenshots a ticket handed off in its own working copy', async ({ onTestFinished }) => {
    const project = cliProject({ config, pipelines }, onTestFinished)

    const { output } = await project.bernard(['run', 'invoices', '--foreground'])

    expect(project.claude.started('describe'), output).toBe(1)
    expect(project.claude.request('describe')).toContain(`"${COPY}"`)
    const copy = join(project.cwd, 'tmp/factory/worktrees/invoices', COPY)
    expect(JSON.parse(readFileSync(copy, 'utf8'))).toEqual(SHOTS)
  })
})
