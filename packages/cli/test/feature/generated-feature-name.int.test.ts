import { execFileSync } from 'node:child_process'
import { FeatureName } from '@bernard/contracts/ids'
import { it as base, describe, expect, type TestContext } from 'vitest'
import { lockOf, takeFeature } from '#cli/processes/lock.ts'
import { fakeSteps } from '#cli-test/helpers/fakes/steps.ts'
import { jiraGitProject, runOnJira } from '#cli-test/helpers/projects/bin-fixtures.ts'
import { type CliProject, cliProject, generatedFeatureOverlay } from '#cli-test/helpers/projects/cli-project.ts'
import { commitRecordsOnRemote, recordFile } from '#cli-test/helpers/records/records-on-remote.ts'
import { killRunServer } from '#cli-test/helpers/runs/run-sessions.ts'

// Pacific/Kiritimati is 14 hours ahead of UTC: from 10:00 UTC on, its date is the next day.
const AHEAD = { TZ: 'Pacific/Kiritimati' }

const utcDay = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'UTC' }).format(new Date())

function project(
  { onTestFinished }: Pick<TestContext, 'onTestFinished'>,
  { defaultPipeline }: { defaultPipeline?: string } = {},
): CliProject {
  const created = cliProject(generatedFeatureOverlay(defaultPipeline), onTestFinished)
  fakeSteps(created, {})
  created.claude.answerTickets()
  return created
}

const it = base.extend<{ undecided: CliProject }>({
  undecided: async ({ onTestFinished }, use) => {
    await use(project({ onTestFinished }))
  },
})

const featureLog = (project: CliProject, feature: string) =>
  recordFile(project.cwd, `docs/features/${feature}/.pipeline/feature/log.jsonl`)

const maintain = (project: CliProject, ...args: string[]) =>
  project.bernard(['run', ...args, '--pipeline', 'maintenance', '--foreground', '--yes'], AHEAD)

describe.concurrent('bernard run with no feature, without a terminal', { timeout: 300_000 }, () => {
  it('starts a maintenance feature named after the pipeline and the UTC date, and prints it', async ({ undecided }) => {
    const day = utcDay()

    const { status, output } = await maintain(undecided)

    expect(status, output).toBe(0)
    expect(output).toContain(`✓ feature maintenance-${day}\n`)
    expect(featureLog(undecided, `maintenance-${day}`)).toContain('"kind":"start"')
    expect(undecided.claude.sessions()).toEqual(['tickets -', 'report -'])
  })

  it('names the second and the third run of the day -2 and -3, leaving the records of the first as they were', async ({
    undecided,
  }) => {
    const day = utcDay()
    expect((await maintain(undecided)).status).toBe(0)
    const first = featureLog(undecided, `maintenance-${day}`)

    const second = await maintain(undecided)
    const third = await maintain(undecided)

    expect(second.status, second.output).toBe(0)
    expect(second.output).toContain(`✓ feature maintenance-${day}-2\n`)
    expect(third.status, third.output).toBe(0)
    expect(third.output).toContain(`✓ feature maintenance-${day}-3\n`)
    expect(featureLog(undecided, `maintenance-${day}-2`)).toContain('"kind":"start"')
    expect(featureLog(undecided, `maintenance-${day}-3`)).toContain('"kind":"start"')
    expect(featureLog(undecided, `maintenance-${day}`)).toBe(first)
  })

  it('takes the next suffix past a name that only records of tickets hold', async ({ undecided }) => {
    const day = utcDay()
    const ticketLog = `docs/features/maintenance-${day}/.pipeline/01/log.jsonl`
    commitRecordsOnRemote(undecided.cwd, { files: { [ticketLog]: '{}\n' }, message: 'a ticket left behind' })

    const { status, output } = await maintain(undecided)

    expect(status, output).toBe(0)
    expect(output).toContain(`✓ feature maintenance-${day}-2\n`)
    expect(featureLog(undecided, `maintenance-${day}`)).toBeUndefined()
    expect(recordFile(undecided.cwd, ticketLog)).toBe('{}')
  })

  it('takes the next suffix past a name that a running process holds, with no record yet', async ({
    undecided,
    onTestFinished,
  }) => {
    const day = utcDay()
    const lock = lockOf({ root: undecided.cwd, scratch: 'tmp/factory' }, FeatureName.parse(`maintenance-${day}`))
    onTestFinished(takeFeature(lock, { refused: () => 'taken' }))

    const { status, output } = await maintain(undecided)

    expect(status, output).toBe(0)
    expect(output).toContain(`✓ feature maintenance-${day}-2\n`)
  })

  it('runs a feature given on a generated pipeline under its own name', async ({ undecided }) => {
    const { status, output } = await maintain(undecided, 'nightly-fixes')

    expect(status, output).toBe(0)
    expect(output).not.toContain('✓ feature maintenance-')
    expect(featureLog(undecided, 'nightly-fixes')).toContain('"kind":"start"')
    expect(featureLog(undecided, `maintenance-${utcDay()}`)).toBeUndefined()
  })

  it('starts the feature of a tracker key given on a generated pipeline', async () => {
    const cwd = jiraGitProject()
    const issue = { key: 'DATA-12', summary: 'Upgrade the dependencies', description: null }
    // biome-ignore lint/style/noProcessEnv: the run finds git on the machine's PATH
    const { PATH = '', HOME = '' } = process.env
    const machine = { PATH, HOME, GH_TOKEN: 'not used before a session' }

    const { stderr } = await runOnJira(cwd, {
      key: 'DATA-12',
      issue,
      machine,
      args: ['--pipeline', 'maintenance'],
      until: 'feature data-12: run',
    })

    const [start] = (recordFile(cwd, 'docs/features/data-12/.pipeline/feature/log.jsonl') ?? '{}').split('\n')
    expect(JSON.parse(start ?? '{}'), stderr).toMatchObject({
      kind: 'start',
      name: 'maintenance',
      trackerKey: 'DATA-12',
    })
    expect(recordFile(cwd, `docs/features/maintenance-${utcDay()}/.pipeline/feature/log.jsonl`)).toBeUndefined()
  })

  it('starts the defaultPipeline when it is generated', async ({ onTestFinished }) => {
    const nightly = project({ onTestFinished }, { defaultPipeline: 'nightly' })
    const day = utcDay()

    const { status, output } = await nightly.bernard(['run', '--foreground', '--yes'], AHEAD)

    expect(status, output).toBe(0)
    expect(output).toContain(`✓ feature nightly-${day}\n`)
    expect(featureLog(nightly, `nightly-${day}`)).toContain('"name":"nightly"')
  })

  it('refuses a pipeline whose feature is required, as a usage error', async ({ undecided: required }) => {
    const { status, stderr } = await required.bernard(['run', '--pipeline', 'feature'])

    expect(status).toBe(2)
    expect(stderr).toContain('bernard run needs a feature')
    expect(required.claude.sessions()).toEqual([])
  })

  it('refuses the defaultPipeline when its feature is required, as a usage error', async ({ onTestFinished }) => {
    const required = project({ onTestFinished }, { defaultPipeline: 'feature' })

    const { status, stderr } = await required.bernard(['run'])

    expect(status).toBe(2)
    expect(stderr).toContain('bernard run needs a feature')
  })

  it('refuses a project with no defaultPipeline, naming --pipeline', async ({ undecided }) => {
    const { status, stderr } = await undecided.bernard(['run'])

    expect(status).toBe(1)
    expect(stderr).toContain('✗ no pipeline is chosen: pass --pipeline <name> or set defaultPipeline;')
    expect(undecided.claude.sessions()).toEqual([])
  })

  it('refuses --fresh on a generated pipeline: there is no feature to restart', async ({ undecided }) => {
    const { status, stderr } = await undecided.bernard(['run', '--pipeline', 'maintenance', '--fresh'])

    expect(status).toBe(2)
    expect(stderr).toContain('nothing to restart: --fresh needs the feature to restart')
    expect(featureLog(undecided, `maintenance-${utcDay()}`)).toBeUndefined()
  })

  it('restarts a generated feature given with --fresh', async ({ undecided }) => {
    const day = utcDay()
    expect((await maintain(undecided)).status).toBe(0)

    const { status, output } = await maintain(undecided, `maintenance-${day}`, '--fresh')

    expect(status, output).toBe(0)
    expect(output).toContain(`feature maintenance-${day}: restarted from the base branch`)
    expect(output).not.toContain(`maintenance-${day}-2`)
  })

  it('gives the run session the generated name as its feature', async ({ undecided, onTestFinished }) => {
    onTestFinished(() => killRunServer(undecided.cwd))
    const day = utcDay()
    undecided.claude.hang('tickets')

    const started = await undecided.bernard(['run', '--pipeline', 'maintenance'], AHEAD)

    expect(started.status, started.output).toBe(0)
    expect(started.stdout).toContain(`✓ feature maintenance-${day}\n`)
    const pid = /runs in its run session in .*, process (\d+)/.exec(started.stdout)?.[1] ?? ''
    expect(execFileSync('ps', ['-o', 'args=', '-p', pid], { encoding: 'utf8' })).toContain(
      `run maintenance-${day} -p maintenance`,
    )
    undecided.claude.release('tickets')
    const attached = await undecided.bernard(['attach', `maintenance-${day}`])
    expect(attached.status, attached.output).toBe(0)
    expect(attached.stdout).not.toContain(`✓ feature maintenance-${day}\n`)
  })
})

describe.concurrent('bernard run with no feature, at a terminal', { timeout: 300_000 }, () => {
  it('starts a maintenance feature asking nothing', async ({ undecided }) => {
    const day = utcDay()

    const terminal = undecided.terminal(['run', '--pipeline', 'maintenance', '--foreground', '--yes'], AHEAD)

    expect(await terminal.exited()).toBe(0)
    expect(terminal.screen()).toContain(`✓ feature maintenance-${day}`)
    expect(terminal.screen()).not.toContain('Feature (slug or tracker key)')
    expect(featureLog(undecided, `maintenance-${day}`)).toContain('"kind":"start"')
  })

  it('asks for the feature of a pipeline whose feature is required', async ({ undecided: required }) => {
    const terminal = required.terminal(['run', '--pipeline', 'feature', '--foreground', '--yes'])
    await terminal.until('Feature (slug or tracker key)')
    terminal.type('invoices')

    expect(await terminal.exited()).toBe(0)
    expect(featureLog(required, 'invoices')).toContain('"name":"feature"')
  })

  it('asks for the pipeline with no defaultPipeline, then for the feature it requires', async ({ undecided }) => {
    const terminal = undecided.terminal(['run', '--foreground', '--yes'])
    await terminal.until('Pipeline')
    terminal.type('feature')
    await terminal.until('Feature (slug or tracker key)')
    terminal.type('invoices')

    expect(await terminal.exited()).toBe(0)
    expect(featureLog(undecided, 'invoices')).toContain('"name":"feature"')
  })

  it('asks for the pipeline with no defaultPipeline, and no feature when it is generated', async ({ undecided }) => {
    const day = utcDay()

    const terminal = undecided.terminal(['run', '--foreground', '--yes'], AHEAD)
    await terminal.until('Pipeline')
    terminal.type('maintenance')

    expect(await terminal.exited()).toBe(0)
    expect(terminal.screen()).not.toContain('Feature (slug or tracker key)')
    expect(featureLog(undecided, `maintenance-${day}`)).toContain('"name":"maintenance"')
  })

  it('takes the defaultPipeline without asking, then asks for the feature it requires', async ({ onTestFinished }) => {
    const required = project({ onTestFinished }, { defaultPipeline: 'feature' })

    const terminal = required.terminal(['run', '--foreground', '--yes'])
    await terminal.until('Feature (slug or tracker key)')
    terminal.type('invoices')

    expect(await terminal.exited()).toBe(0)
    expect(terminal.screen()).not.toContain('Pipeline')
    expect(featureLog(required, 'invoices')).toContain('"name":"feature"')
  })

  it('still asks for the feature to restart with --fresh on a pipeline whose feature is required', async ({
    undecided: required,
  }) => {
    const terminal = required.terminal(['run', '--pipeline', 'feature', '--fresh', '--foreground', '--yes'])
    await terminal.until('Feature (slug or tracker key)')
    terminal.type('invoices')

    expect(await terminal.exited()).toBe(0)
    expect(featureLog(required, 'invoices')).toContain('"name":"feature"')
  })
})
