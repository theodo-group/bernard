import { type ChildProcess, spawn } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { FeatureName } from '@bernard/contracts/ids'
import { describe, expect, it, type TestContext } from 'vitest'
import { holderOf, lockOf, stopHolder } from '#cli/processes/lock.ts'
import { LONGER_THAN_A_TEST_MS } from '#cli-test/helpers/machine/processes.ts'
import { type CliProject, cliProject } from '#cli-test/helpers/projects/cli-project.ts'
import type { Started } from '#cli-test/helpers/runs/bernard-cli.ts'
import { seen } from '#cli-test/helpers/runs/changes.ts'

const SCRATCH = 'tmp/factory'

const limitedTo = (maxWorkspaces: number) => ({
  config: `export default {
  harness: 'claude-code',
  project: { name: 'Acme' },
  adapters: { forge: { type: 'github' }, runner: { type: 'local', maxWorkspaces: ${maxWorkspaces} } },
  defaultPipeline: 'main',
}
`,
  pipelines: `export default { pipelines: {
  main: {
    upstream: { start: 'plan', steps: { plan: { prompt: 'plan', onPass: 'tickets' }, tickets: { prompt: 'tickets', onPass: 'DELIVER' } } },
    downstream: { start: 'report', steps: { report: { prompt: 'report', onPass: 'DONE' } } }, delivery: { graphs: { ticket: { start: 'build', steps: { build: { prompt: 'build', onPass: 'review' }, review: { gate: true, onPass: 'report' }, report: { prompt: 'report', onPass: 'DONE' } } } } },
  },
} }
`,
})

const invoices = FeatureName.parse('invoices')
const orders = FeatureName.parse('orders')

const STARTS = /✓ feature (\w+) runs in its run session in the checkout .+, process (\d+)/

function limited(context: Pick<TestContext, 'onTestFinished'>, maxWorkspaces = 2): CliProject {
  const project = cliProject(limitedTo(maxWorkspaces), context.onTestFinished)
  context.onTestFinished(() => {
    for (const feature of [invoices, orders]) {
      stopHolder(lockOf({ root: project.cwd, scratch: SCRATCH }, feature))
    }
  })
  return project
}

const driverOf = (project: CliProject, feature: FeatureName) =>
  holderOf(lockOf({ root: project.cwd, scratch: SCRATCH }, feature))

const claimOf = (project: CliProject, name: string) => join(project.cwd, SCRATCH, 'slots', `${name}.lock`)

function heldByAnother(
  project: CliProject,
  { onTestFinished }: Pick<TestContext, 'onTestFinished'>,
): ChildProcess & { pid: number } {
  const holder = spawn('sleep', [String(LONGER_THAN_A_TEST_MS / 1_000)], { stdio: 'ignore' })
  onTestFinished(() => {
    holder.kill('SIGKILL')
  })
  if (holder.pid === undefined) {
    throw new Error('sleep did not start')
  }
  mkdirSync(join(project.cwd, SCRATCH, 'slots'), { recursive: true })
  writeFileSync(
    claimOf(project, 'feature.orders'),
    JSON.stringify({ pid: holder.pid, since: new Date().toISOString() }),
  )
  return Object.assign(holder, { pid: holder.pid })
}

const queued = (launch: Started, line: string) =>
  launch.reached(() => launch.output().includes(line), { what: line, signals: [] })

const planned = (project: CliProject) => seen(join(project.root, 'claude'), () => project.claude.started('plan') === 1)

async function freed(holder: ChildProcess): Promise<void> {
  const exited = new Promise((resolve) => holder.once('exit', resolve))
  holder.kill()
  await exited
}

describe.concurrent('a launch that finds no free feature slot', () => {
  it('prints its place in the queue with `bernard run`, starts nothing, then starts once a slot frees', async (context) => {
    const project = limited(context)
    project.claude.hang('plan')
    const holder = heldByAnother(project, context)

    const launch = project.start(['run', 'invoices'])
    await queued(launch, 'queued: place 1 of 1')
    const driverWhileQueued = driverOf(project, invoices)
    await freed(holder)
    const { code } = await launch.closed
    await planned(project)

    expect(driverWhileQueued).toBeUndefined()
    expect(code, launch.output()).toBe(0)
    expect(launch.output()).toMatch(STARTS)
    const driver = driverOf(project, invoices)
    expect(driver?.pid).toBe(Number(launch.output().match(STARTS)?.[2]))
    expect(JSON.parse(readFileSync(claimOf(project, 'feature.invoices'), 'utf8')).pid).toBe(driver?.pid)
  })

  it('prints its place in the queue with `bernard resume`, then resumes once a slot frees', async (context) => {
    const project = limited(context)
    const first = await project.bernard(['run', 'invoices', '--foreground'])
    expect(first.stdout, first.output).toContain('waiting on a human at review')
    const holder = heldByAnother(project, context)

    const launch = project.start(['resume', 'invoices', '-t', '01', '--approve'])
    await queued(launch, 'queued: place 1 of 1')
    const driverWhileQueued = driverOf(project, invoices)
    await freed(holder)
    const { code } = await launch.closed
    await seen(join(project.root, 'claude'), () => project.claude.started('report') >= 1)

    expect(driverWhileQueued).toBeUndefined()
    expect(code, launch.output()).toBe(0)
    expect(launch.output()).toMatch(STARTS)
  })

  it.for(['SIGINT', 'SIGHUP'] as const)(
    'is dropped by %s while it waits, saying so, and starts nothing',
    async (signal, context) => {
      const project = limited(context)
      project.claude.hang('plan')
      heldByAnother(project, context)

      const launch = project.start(['run', 'invoices'])
      await queued(launch, 'queued: place 1 of 1')
      launch.child.kill(signal)
      const { code } = await launch.closed

      expect(code, launch.output()).toBe(1)
      expect(launch.output()).toContain('launch dropped: not started')
      expect(launch.output()).not.toMatch(STARTS)
      expect(driverOf(project, invoices)).toBeUndefined()
      expect(existsSync(join(project.cwd, SCRATCH, 'runs', 'invoices', 'run-session.pid'))).toBe(false)
      expect(existsSync(claimOf(project, 'feature.invoices'))).toBe(false)
      expect(project.claude.started('plan')).toBe(0)
    },
  )
})

describe.concurrent('launches from one checkout', () => {
  it('start at once with a free slot, printing no place', async (context) => {
    const project = limited(context)
    project.claude.hang('plan')

    const launch = project.start(['run', 'invoices'])
    const { code } = await launch.closed
    await planned(project)

    expect(code, launch.output()).toBe(0)
    expect(launch.output()).toMatch(STARTS)
    expect(launch.output()).not.toContain('queued:')
  })

  it('take the one feature slot of a limit of 2 in turn, the second once the first run ends', async (context) => {
    const project = limited(context)
    project.claude.hang('plan')

    const [one, other] = [project.start(['run', 'invoices']), project.start(['run', 'orders'])]
    const oneFirst = await Promise.race([one.closed.then(() => true), other.closed.then(() => false)])
    const [first, second] = oneFirst ? [one, other] : [other, one]
    const firstFeature = FeatureName.parse(first.output().match(STARTS)?.[1] ?? 'none')
    const secondFeature = firstFeature === invoices ? orders : invoices
    await queued(second, 'queued: place 1 of 1')
    const secondDriverWhileQueued = driverOf(project, secondFeature)
    stopHolder(lockOf({ root: project.cwd, scratch: SCRATCH }, firstFeature))
    const { code } = await second.closed

    expect(first.output()).not.toContain('queued:')
    expect(secondDriverWhileQueued).toBeUndefined()
    expect(code, second.output()).toBe(0)
    expect(second.output()).toMatch(STARTS)
    expect(second.output().match(STARTS)?.[1]).toBe(secondFeature)
  })

  it('refuse a second launch of the feature the first one starts while both wait, saying who drives it', async (context) => {
    const project = limited(context)
    project.claude.hang('plan')
    const holder = heldByAnother(project, context)

    const first = project.start(['run', 'invoices'])
    await queued(first, 'queued: place 1 of 1')
    const second = project.start(['run', 'invoices'])
    await queued(second, 'queued: place 2 of 2')
    await freed(holder)
    const { code } = await second.closed
    await first.closed

    expect(code, second.output()).not.toBe(0)
    expect(second.output()).toMatch(/feature invoices is driven by process \d+/)
    expect(second.output()).not.toMatch(STARTS)
    expect(first.output()).toMatch(STARTS)
    await planned(project)
  })
})
