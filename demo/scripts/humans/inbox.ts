import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { fakeClaude } from '../../../packages/cli/test/helpers/fakes/claude.ts'
import { scratchProject } from '../../../packages/cli/test/helpers/projects/scratch-project.ts'
import { bernardCli, type Started } from '../../../packages/cli/test/helpers/runs/bernard-cli.ts'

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
      build: {
        command: 'case "$PWD" in *-02) touch ../../build-02; while [ ! -e ../../release-02 ]; do sleep 0.2; done ;; esac',
        onPass: 'review',
      },
      review: { gate: true, onPass: 'ticket-report' },
      'ticket-report': { segment: 'ticket-report', exits: { reported: 'DONE' } },
    } } } },
  },
} }
`,
})
const claude = fakeClaude(join(project.root, 'claude'))
claude.answerTickets({ id: '01' }, { id: '02' })
const env = {
  PATH: `${claude.bin}:${resolve(process.execPath, '..')}:/usr/local/bin:/usr/bin:/bin`,
  HOME: project.root,
  CLAUDE_CODE_OAUTH_TOKEN: 'token',
}
const cli = bernardCli(project.cwd, env)
const cleanUp = async () => {
  await cli.stopAll()
  project.remove()
}
process.on('SIGINT', () => {
  void cleanUp().then(() => process.exit(130))
})

const scratch = join(project.cwd, 'tmp/factory')
const signals = [join(project.root, 'claude'), scratch, join(project.root, 'origin.git/refs/heads/bernard')]
const inbox = join(scratch, 'inbox/invoices')
const building02 = () => existsSync(join(scratch, 'build-02')) && !existsSync(join(scratch, 'release-02'))
const waitsAtGate = async (ticket: string) =>
  (await cli.bernard(['status', 'invoices'])).stdout.includes(`ticket ${ticket}  waiting on a human at review`)

async function approve(ticket: string, run: Started) {
  // WARNING: the run is paused while the answer is written, so that the demo reads the inbox before the run takes it.
  run.child.kill('SIGSTOP')
  try {
    const answered = await cli.bernard(['resume', 'invoices', '-t', ticket, '--approve'])
    console.log(
      `==> bernard resume invoices -t ${ticket} --approve: exit ${answered.status}\n${answered.output.trim()}`,
    )
    const files = existsSync(inbox) ? readdirSync(inbox).filter((name) => name.endsWith('.json')) : []
    for (const file of files) {
      console.log(`==> tmp/factory/inbox/invoices/${file}\n${readFileSync(join(inbox, file), 'utf8').trim()}`)
    }
    if (answered.status !== 0 || files.length !== 1) {
      throw new Error(`the answer to ticket ${ticket} was not written to the inbox`)
    }
  } finally {
    run.child.kill('SIGCONT')
  }
}

try {
  const run = cli.start(['run', 'invoices', '--foreground'])
  await run.reached(async () => building02() && (await waitsAtGate('01')), {
    what: 'ticket 01 at its gate while the build of 02 runs',
    signals,
  })
  console.log(
    `==> process ${run.child.pid} drives feature invoices: ticket 01 waits at its gate, ticket 02's build runs`,
  )

  await approve('01', run)
  const sent = 'ticket 01: gate.approved sent from the command line'
  await run.reached(() => run.output().includes(sent), { what: 'the answer taken', signals })
  console.log(`==> the running process: ${sent}`)
  if (!building02()) {
    throw new Error("ticket 02's build ended before the answer to ticket 01 was taken")
  }
  console.log("==> ticket 02's build still runs")

  writeFileSync(join(scratch, 'release-02'), '')
  await run.reached(() => waitsAtGate('02'), { what: 'ticket 02 at its gate', signals })
  await approve('02', run)
  const { code } = await run.closed
  console.log(`==> the run's end, exit ${code}\n${run.output().trim()}`)
  if (code !== 0 || !run.output().includes('ticket 02: gate.approved sent from the command line')) {
    throw new Error('the run did not deliver the feature with both answers taken from the inbox')
  }
} finally {
  await cleanUp()
}
