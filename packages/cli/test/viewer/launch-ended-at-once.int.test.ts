import { chmodSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { FeatureName } from '@bernard/contracts/ids'
import { describe, expect, it, type TestContext } from 'vitest'
import { loadConfig } from '#cli/config.ts'
import { viewerActions } from '#cli/viewer/actions.ts'
import { cliProject } from '#cli-test/helpers/projects/cli-project.ts'
import { branchRecordReads, branchRecords } from '#cli-test/helpers/records/branch-records.ts'
import { createJsonlTelemetry } from '#cli-test/helpers/records/telemetry.ts'
import { checkoutHost, killRunServer } from '#cli-test/helpers/runs/run-sessions.ts'
import { gated } from '#cli-test/helpers/runs/stopped-run.ts'
import { createWorkspaceSlots } from '#cli-test/helpers/runs/workspace-slots.ts'

const invoices = FeatureName.parse('invoices')

const USAGE = Array.from({ length: 12 }, (_, line) => `  bernard command ${line}`).join('\n')

describe.concurrent('a launch from the viewer whose run session ends at once', () => {
  const launched = (context: Pick<TestContext, 'onTestFinished'>, output: string) =>
    launchedWith(context, `#!/bin/sh\ncat <<'OUTPUT'\n${output}\nOUTPUT\nexit 2\n`)

  async function launchedWith({ onTestFinished }: Pick<TestContext, 'onTestFinished'>, script: string) {
    const project = cliProject(gated('none'), onTestFinished)
    onTestFinished(() => killRunServer(project.cwd))
    const bernard = join(project.root, 'bernard.sh')
    writeFileSync(bernard, script)
    chmodSync(bernard, 0o755)
    const actions = viewerActions(await loadConfig(join(project.cwd, '.factory')), {
      cwd: project.cwd,
      env: project.env,
      adapterEnvs: [],
      createRunner: () => {
        throw new Error('the viewer starts no runner of its own')
      },
      createRecords: branchRecords,
      createTelemetry: createJsonlTelemetry,
      createRecordReads: branchRecordReads,
      createTracker: async () => undefined,
      findStranded: async () => [],
      createWorkspaceSlots,
      closing: new AbortController().signal,
      checkRunner: async () => {},
      createRunHost: async (_, options) => checkoutHost(project.cwd, { bernard: options.bernard, env: options.env }),
      log: () => {},
      warn: () => {},
      bernard: [bernard],
      user: 'Alice',
      isRefusal: (error): error is Error => error instanceof Error,
    })
    const result = await actions.run({ launch: 'ended', feature: invoices, fresh: false })
    return { result, launches: actions.launches([]) }
  }

  it('fails the start of its process, its checks done, and refuses with the error the process named', async (context) => {
    const { result, launches } = await launched(
      context,
      `✗ Unknown option '--foreground'. Run \`bernard --help\` for the usage.\n\n${USAGE}`,
    )

    expect(result).toEqual({
      refused: "✗ Unknown option '--foreground'. Run `bernard --help` for the usage.",
      why: 'refused',
    })
    expect(launches).toEqual([
      expect.objectContaining({
        id: 'ended',
        state: 'failed',
        code: 2,
        at: { checking: expect.any(String), spawning: expect.any(String), failed: expect.any(String) },
        log: expect.arrayContaining([
          "✗ Unknown option '--foreground'. Run `bernard --help` for the usage.",
          USAGE.split('\n')[11],
        ]),
      }),
    ])
  })

  it('refuses with the whole of the last error it names, not a warning before it', async (context) => {
    const { result } = await launched(
      context,
      `✗ the runs of the feature working copies are not copied\nresuming invoices\n✗ the runner cannot start:\n  tmux: command not found\n\n${USAGE}`,
    )

    expect(result).toEqual({
      refused: '✗ the runner cannot start:\n  tmux: command not found',
      why: 'refused',
    })
  })

  it('refuses with the last lines of its output when none names an error', async (context) => {
    const { result } = await launched(context, `starting\n${USAGE}`)

    expect(result).toEqual({ refused: USAGE.split('\n').slice(-5).join('\n'), why: 'refused' })
  })

  it('refuses with its exit code when it wrote nothing', async (context) => {
    const { result } = await launched(context, '')

    expect(result).toEqual({ refused: 'the run session ended at once with code 2, with no output', why: 'refused' })
  })

  it("hands its run session the name of the viewer's user, as who started the run", async (context) => {
    const { result } = await launchedWith(context, `#!/bin/sh\necho "✗ started by $BERNARD_STARTED_BY"\nexit 2\n`)

    expect(result).toEqual({ refused: '✗ started by Alice', why: 'refused' })
  })
})
