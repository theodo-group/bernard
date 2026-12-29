import { join, resolve } from 'node:path'
import { fakeClaude } from '../../../packages/cli/test/helpers/fakes/claude.ts'
import { scratchProject } from '../../../packages/cli/test/helpers/projects/scratch-project.ts'
import { bernardCli } from '../../../packages/cli/test/helpers/runs/bernard-cli.ts'

const project = scratchProject({
  config: `export default {
  harness: 'claude-code',
  project: { name: 'Acme' },
  adapters: { forge: { type: 'github' }, runner: { type: 'local' } },
  defaultPipeline: 'main',
}
`,
  pipelines: `export default { pipelines: {
  main: {
    upstream: { start: 'plan', steps: { plan: { prompt: 'Plan the feature.', onPass: 'tickets' }, tickets: { prompt: 'Cut the tickets.', onPass: 'DELIVER' } } },
    downstream: { start: 'report', steps: { report: { prompt: 'Report on the feature.', onPass: 'DONE' } } },
    delivery: { graphs: { ticket: { start: 'build', steps: {
      build: { prompt: 'Build the ticket.', onPass: 'ticket-report' },
      'ticket-report': { segment: 'ticket-report', exits: { reported: 'DONE' } },
    } } } },
  },
} }
`,
})
const claude = fakeClaude(join(project.root, 'claude'))
claude.decide('plan', [
  {
    id: 'currency',
    question: 'Which currency do the totals use?',
    choice: 'EUR',
    why: 'The client invoices in euros.',
    options: ['USD'],
  },
  {
    id: 'rounding',
    question: 'Where are the totals rounded?',
    choice: 'per line',
    why: 'The plan sums rounded lines.',
  },
])
claude.decide('build', [
  {
    id: 'vat',
    question: 'Do the totals include VAT?',
    choice: 'excluded',
    why: 'The ticket names net amounts.',
    options: ['included'],
  },
])
const cli = bernardCli(project.cwd, {
  PATH: `${claude.bin}:${resolve(process.execPath, '..')}:/usr/local/bin:/usr/bin:/bin`,
  HOME: project.root,
  CLAUDE_CODE_OAUTH_TOKEN: 'token',
})
const cleanUp = async () => {
  await cli.stopAll()
  project.remove()
}
process.on('SIGINT', () => {
  void cleanUp().then(() => process.exit(130))
})

async function bernard(args: string[], exit: number): Promise<string> {
  const { status, output } = await cli.bernard([...args, '--foreground'])
  console.log(`==> bernard ${args.join(' ')} --foreground: exit ${status}\n${output.trim()}\n`)
  if (status !== exit) {
    throw new Error(`bernard ${args.join(' ')} exited ${status}, not ${exit}`)
  }
  return output
}

try {
  const planWaits = await bernard(['run', 'invoices'], 1)
  if (!planWaits.includes('waiting on the decisions of plan')) {
    throw new Error('plan does not wait on its decisions')
  }

  const buildWaits = await bernard(['resume', 'invoices', '--keep'], 1)
  console.log(`==> plan ran ${claude.started('plan')} time(s): its two decisions kept`)
  if (claude.started('plan') !== 1 || !buildWaits.includes('waiting on the decisions of build')) {
    throw new Error('keeping the decisions of plan ran it again, or build does not wait on its decision')
  }

  await bernard(['resume', 'invoices', '-t', '01', '--answer', 'vat=included'], 0)
  const answers = /"answers": \{[^}]*\}/.exec(claude.request('build', '01') ?? '')?.[0]
  console.log(`==> build ran ${claude.started('build', '01')} time(s), its last request holding ${answers}`)
  if (claude.started('build', '01') !== 2 || answers === undefined || !answers.includes('"vat": "included"')) {
    throw new Error('changing the decision of build did not run it again with the answers')
  }
} finally {
  await cleanUp()
}
