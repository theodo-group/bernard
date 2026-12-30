import { readdirSync, readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { fakeClaude } from '../../../packages/cli/test/helpers/fakes/claude.ts'
import { scratchProject } from '../../../packages/cli/test/helpers/projects/scratch-project.ts'
import { bernardCli } from '../../../packages/cli/test/helpers/runs/bernard-cli.ts'
import type { StepProfile } from '../../../packages/viewer/shared/project.ts'

const MB = 1024 * 1024
const CHILDREN = 3
const HELD_MB = 100
const HOLD = `const held = Buffer.alloc(${HELD_MB} * 1048576, 1); setTimeout(() => {}, 6000)`
const BUILD = `for i in $(seq ${CHILDREN}); do node -e '${HOLD}' & done; wait`

interface Usage {
  durationMs: number
  cpuMs?: number
  peakMemoryBytes?: number
  machine?: { runner: string; platform: string; method: string }
}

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
    downstream: { start: 'report', steps: { report: { prompt: 'Report on the feature.', model: 'balanced', onPass: 'DONE' } } },
    delivery: { graphs: { ticket: { start: 'build', steps: {
      build: { command: ${JSON.stringify(BUILD)}, onPass: 'ticket-report' },
      'ticket-report': { segment: 'ticket-report', exits: { reported: 'DONE' } },
    } } } },
  },
} }
`,
})
const claude = fakeClaude(join(project.root, 'claude'))
const env = {
  PATH: `${claude.bin}:${resolve(process.execPath, '..')}:/usr/local/bin:/usr/bin:/bin`,
  HOME: project.root,
  CLAUDE_CODE_OAUTH_TOKEN: 'token',
}
const cli = bernardCli(project.cwd, env)

const megabytes = (bytes: number | undefined) => (bytes === undefined ? '-' : `${(bytes / MB).toFixed(0)} MB`)
const seconds = (ms: number | undefined) => (ms === undefined ? '-' : `${(ms / 1000).toFixed(2)} s`)
const figures = (usage: Usage | undefined) =>
  usage === undefined
    ? 'no usage'
    : `${seconds(usage.durationMs)} long, CPU time ${seconds(usage.cpuMs)}, peak memory ${megabytes(usage.peakMemoryBytes)}, ${
        usage.machine === undefined
          ? 'no machine: no meter measured it'
          : `measured on ${usage.machine.runner} ${usage.machine.platform} by ${usage.machine.method}`
      }`

const lines = (path: string) =>
  readFileSync(path, 'utf8')
    .trim()
    .split('\n')
    .map((line) => JSON.parse(line))

try {
  console.log(
    `==> bernard run on the local runner: ticket 01's build command holds ${HELD_MB} MB in each of ${CHILDREN} children`,
  )
  const ran = await cli.bernard(['run', 'invoices', '--foreground'])
  if (ran.status !== 0) {
    throw new Error(`bernard run ended with ${ran.status}:\n${ran.output}`)
  }

  const record = lines(join(project.cwd, 'tmp/factory/records/invoices/docs/features/invoices/.pipeline/01/log.jsonl'))
  const recorded: Usage | undefined = record.find((line) => line.kind === 'result' && line.step === 'build')?.usage
  console.log(`==> the record line of build #1: ${figures(recorded)}`)
  const runs = join(project.cwd, 'tmp/factory/runs')
  const traced: Usage | undefined = readdirSync(runs)
    .flatMap((run) => lines(join(runs, run, 'events.jsonl')))
    .find((event) => event.type === 'step.end' && event.step === 'build')?.usage
  console.log(`==> the step.end event of build #1 in the trace: ${figures(traced)}`)
  if (JSON.stringify(recorded) !== JSON.stringify(traced)) {
    throw new Error('the record line and the trace hold different usage for build #1')
  }
  if (process.platform === 'linux' || process.platform === 'darwin') {
    const held = CHILDREN * HELD_MB * MB
    if (recorded?.peakMemoryBytes === undefined || recorded.peakMemoryBytes < held) {
      throw new Error(`the peak memory of build #1 is not the ${megabytes(held)} its children hold`)
    }
    console.log(`✓ the peak counts the ${megabytes(held)} the ${CHILDREN} children hold, and the memory of node itself`)
  } else {
    console.log('==> no meter measures on this platform: the attempt ran and recorded no figure, never 0')
  }

  console.log(
    '==> bernard optimise digest: the usage profile of each step, and its rows per runner, platform and method',
  )
  const digested = await cli.bernard(['optimise', 'digest'])
  if (digested.status !== 0) {
    throw new Error(`bernard optimise digest ended with ${digested.status}:\n${digested.output}`)
  }
  const { steps }: { steps: StepProfile[] } = JSON.parse(digested.stdout)
  for (const step of steps) {
    console.log(
      `  ${step.step}: ${step.attempts} attempts, median ${seconds(step.medianMs)}, ${step.withoutMachine} without a machine`,
    )
    for (const machine of step.machines) {
      console.log(
        `    ${machine.runner} ${machine.platform} ${machine.method}: ${machine.attempts} attempts, ${machine.withoutMeasure.cpuMs} without CPU time, ${machine.withoutMeasure.peakMemoryBytes} without peak memory, CPU time median ${seconds(machine.cpuMs?.median)} max ${seconds(machine.cpuMs?.max)}, peak memory median ${megabytes(machine.peakMemoryBytes?.median)} max ${megabytes(machine.peakMemoryBytes?.max)}`,
      )
    }
  }
  const build = steps.find((step) => step.step === 'build')
  if (recorded?.machine === undefined) {
    if ((build?.withoutMachine ?? 0) < 1) {
      throw new Error('the digest counts no attempt of build without a machine, though its record holds none')
    }
  } else {
    const { runner, platform, method } = recorded.machine
    const row = build?.machines.find(
      (machine) => machine.runner === runner && machine.platform === platform && machine.method === method,
    )
    if (row === undefined || row.peakMemoryBytes?.max !== recorded.peakMemoryBytes) {
      throw new Error(`the digest has no row of build for ${runner} ${platform} ${method} with its peak memory`)
    }
    console.log(`✓ the digest's row of build for ${runner} ${platform} ${method} holds the peak of its record`)
  }
} finally {
  await cli.stopAll()
  project.remove()
}
