import { execFileSync, spawnSync } from 'node:child_process'
import { chmodSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { fakeClaude } from '../../../packages/cli/test/helpers/fakes/claude.ts'
import { scratchProject } from '../../../packages/cli/test/helpers/projects/scratch-project.ts'

const PIPELINES = `import { agent, definePipelines, definePrompt, z } from '@theodo/bernard/config'

const note = definePrompt(
  z.strictObject({ lines: z.int().min(1) }),
  ({ lines }, { project }) => \`Say what the ticket changed in \${project.name}, in \${lines} lines.\`,
)

export default definePipelines({ pipelines: {
  main: {
    upstream: { start: 'tickets', steps: { tickets: agent('Cut the plan into tickets.', { onPass: 'DELIVER' }) } },
    downstream: { start: 'report', steps: { report: agent('Say what the feature delivered.', { onPass: 'DONE' }) } },
    delivery: {
      graphs: {
        ticket: {
          start: 'note',
          steps: {
            note: agent(note({ lines: 3 }), { onPass: 'report' }),
            report: { segment: 'ticket-report', exits: { reported: 'DONE' } },
          },
        },
      },
    },
  },
} })
`
const project = scratchProject({
  config: `export default {
  harness: 'claude-code',
  project: { name: 'Acme' },
  adapters: { forge: { type: 'github' }, runner: { type: 'local' } },
  defaultPipeline: 'main',
}
`,
  pipelines: PIPELINES,
})
const claude = fakeClaude(join(project.root, 'claude'))
claude.answerTickets({ id: '01' })
// Warning: a `claude` ahead of the fake one on the PATH keeps the prompt each step session gets, its last argument,
// which no record holds.
const shim = join(project.root, 'shim')
mkdirSync(shim)
writeFileSync(
  join(shim, 'claude'),
  `#!/bin/sh
case " $* " in *' --json-schema '*) for prompt; do :; done; printf '%s\\n' "$prompt" >> '${join(project.root, 'prompts.log')}' ;; esac
exec '${claude.bin}/claude' "$@"
`,
)
chmodSync(join(shim, 'claude'), 0o755)
const env = {
  PATH: `${shim}:${claude.bin}:${resolve(process.execPath, '..')}:/usr/local/bin:/usr/bin:/bin`,
  HOME: project.root,
  CLAUDE_CODE_OAUTH_TOKEN: 'token',
}
const bin = resolve(import.meta.dirname, '..', '..', '..', 'packages', 'cli', 'src', 'bin.ts')

try {
  console.log('==> a throwaway project: a free-text tickets step and downstream report, a ticket note with params')
  console.log(PIPELINES.replace(/^/gm, '    '))
  const run = spawnSync(process.execPath, [bin, 'run', 'invoices', '--foreground', '--cwd', project.cwd], {
    env,
    encoding: 'utf8',
  })
  if (run.status !== 0) {
    throw new Error(`bernard run exited ${run.status}:\n${run.stdout}${run.stderr}`)
  }

  console.log('==> the prompts the sessions got, written when each started')
  console.log(readFileSync(join(project.root, 'prompts.log'), 'utf8').replace(/^/gm, '    '))

  const records = (path: string) =>
    execFileSync('git', ['--git-dir', join(project.root, 'origin.git'), 'show', `bernard/records:${path}`], {
      encoding: 'utf8',
    })
  const [start] = records('docs/features/invoices/.pipeline/feature/log.jsonl').split('\n')
  const { pipeline } = JSON.parse(start ?? '{}')
  const prompts = {
    'upstream tickets': pipeline.upstream.steps.tickets.prompt,
    'downstream report': pipeline.downstream.steps.report.prompt,
    'ticket note': pipeline.delivery.graphs.ticket.steps.note.prompt,
  }
  console.log("==> the record's start line: each agent step's params, or freeText for a text, never the text")
  for (const [step, prompt] of Object.entries(prompts)) {
    console.log(`    ${step}: ${JSON.stringify(prompt)}`)
  }
  if (
    JSON.stringify(Object.values(prompts)) !==
    JSON.stringify([{ freeText: true }, { freeText: true }, { params: { lines: 3 } }])
  ) {
    throw new Error('the start line does not record the params of the ticket note and freeText for the others')
  }
  if (start?.includes('in 3 lines')) {
    throw new Error("the start line holds a prompt's text")
  }
  console.log('✓ the run recorded { params } and { freeText: true }, and the sessions got the text')
} finally {
  project.remove()
}
