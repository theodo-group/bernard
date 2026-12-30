import { it as base, describe, expect } from 'vitest'
import { type CliProject, cliProject, generatedFeatureOverlay } from '#cli-test/helpers/projects/cli-project.ts'
import { recordFile } from '#cli-test/helpers/records/records-on-remote.ts'
import { killRunServer } from '#cli-test/helpers/runs/run-sessions.ts'

const overlay = (command?: string) => {
  const generated = generatedFeatureOverlay()
  return command === undefined
    ? generated
    : { ...generated, config: generated.config.replace('adapters:', `dryRun: { command: '${command}' },\n  adapters:`) }
}

const it = base.extend<{ timed: CliProject }>({
  timed: async ({ onTestFinished }, use) => {
    await use(cliProject(overlay(), onTestFinished))
  },
})

const dryRun = (project: CliProject, args: string[]) =>
  project.bernard(['run', ...args, '--pipeline', 'dry-run', '--yes'], { DRY_RUN_SECONDS: '1' })

const featureLog = (project: CliProject, feature: string) =>
  recordFile(project.cwd, `docs/features/${feature}/.pipeline/feature/log.jsonl`)

const nameIn = (output: string) => /✓ feature (dry-run-\S+)\n/.exec(output)?.[1] ?? ''

describe.concurrent('bernard run --pipeline dry-run', { timeout: 300_000 }, () => {
  it('ends the feature it names after its timer, with no session', async ({ timed }) => {
    const { status, output } = await dryRun(timed, ['--foreground'])

    expect(status, output).toBe(0)
    expect(featureLog(timed, nameIn(output))).toContain('"name":"dry-run"')
    expect(timed.claude.sessions()).toEqual([])
  })

  it('runs under the name it is given', async ({ timed }) => {
    const { status, output } = await dryRun(timed, ['my-check', '--foreground'])

    expect(status, output).toBe(0)
    expect(featureLog(timed, 'my-check')).toContain('"name":"dry-run"')
  })

  it('names each launch of a series started at once apart', async ({ timed, onTestFinished }) => {
    onTestFinished(() => killRunServer(timed.cwd))

    const launched = await Promise.all([1, 2, 3, 4].map(() => dryRun(timed, [])))

    expect(launched.map(({ status }) => status)).toEqual([0, 0, 0, 0])
    const names = launched.map(({ output }) => nameIn(output))
    expect(new Set(names).size, names.join(', ')).toBe(4)
    const attached = await Promise.all(names.map((name) => timed.bernard(['attach', name])))
    expect(
      attached.map(({ status }) => status),
      attached.map(({ output }) => output).join('\n'),
    ).toEqual([0, 0, 0, 0])
  })

  it('stalls at the first failure of the command a project sets', async ({ onTestFinished }) => {
    const project = cliProject(overlay('echo checked >> "$HOME/checks"; exit 3'), onTestFinished)

    const { status, output } = await dryRun(project, ['--foreground'])

    expect(status, output).toBe(1)
    expect(output).toContain('the command exited with 3')
    expect(output.match(/report #\d+/g)).not.toContain('report #2')
  })
})
