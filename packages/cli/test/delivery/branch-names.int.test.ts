import { chmodSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { cliProject } from '#cli-test/helpers/projects/cli-project.ts'

const CONFIG = {
  config: `export default {
  harness: 'claude-code',
  project: { name: 'Acme' },
  adapters: { forge: { type: 'github' }, runner: { type: 'local' } },
  branches: { feature: 'feature/{feature}_{slug}', ticket: 'feat/{feature}.{ticket}' },
  defaultPipeline: 'main',
}
`,
  pipelines: `export default { pipelines: {
  main: {
    upstream: { start: 'plan', steps: { plan: { prompt: 'plan', onPass: 'tickets' }, tickets: { prompt: 'tickets', onPass: 'DELIVER' } } },
    downstream: { start: 'report', steps: { report: { prompt: 'report', onPass: 'DONE' } } }, delivery: { graphs: { ticket: { start: 'build', maxFailures: 0, steps: { build: { command: 'git push -q -u origin HEAD', onPass: 'review' }, review: { gate: true, onPass: 'ticket-report' }, 'ticket-report': { segment: 'ticket-report', exits: { reported: 'DONE' } } } } } },
  },
} }
`,
}

describe('the names of the branches of a project that sets them', { timeout: 120_000 }, () => {
  it('reach a remote whose push rule refuses the default ticket names: it holds only branches named by the config', async ({
    onTestFinished,
  }) => {
    const project = cliProject(CONFIG, onTestFinished)
    const hook = join(project.root, 'origin.git/hooks/pre-receive')
    writeFileSync(
      hook,
      `#!/bin/sh\nwhile read old new ref; do case "$ref" in refs/heads/ticket/*|refs/heads/feat/invoices-*) echo "push rule: $ref refused" >&2; exit 1 ;; esac; done\n`,
    )
    chmodSync(hook, 0o755)
    project.claude.answerTickets({ id: '01' })

    const { output } = await project.bernard(['run', 'invoices', '--foreground'])

    expect(output).toContain('ticket 01  waiting on a human at review')
    const branches = project
      .git('--git-dir', join(project.root, 'origin.git'), 'for-each-ref', '--format=%(refname:short)', 'refs/heads')
      .split('\n')
      .filter(Boolean)
    expect(branches).toContain('feat/invoices.01')
    expect(branches).toContain('bernard/records')
    expect(
      branches.filter(
        (branch) => !/^(main|bernard\/records|feature\/invoices(_.+)?|feat\/invoices\.\d+)$/.test(branch),
      ),
    ).toEqual([])
  })
})
