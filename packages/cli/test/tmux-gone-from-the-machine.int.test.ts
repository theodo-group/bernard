import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { FeatureName } from '@bernard/contracts/ids'
import { describe, expect, it, vi } from 'vitest'
import { strandedAttempts } from '#cli/adapters/local/supervisor-here.ts'
import { loadConfig } from '#cli/config.ts'
import { viewerActions } from '#cli/viewer/actions.ts'
import { branchRecordReads } from './helpers/branch-records.ts'
import { type CliProject, cliProject } from './helpers/cli-project.ts'
import { checkoutHost, killRunServer } from './helpers/run-sessions.ts'
import { gated, stoppedWhileBuilding } from './helpers/stopped-run.ts'
import { SUPERVISORS } from './helpers/supervisors.ts'
import { createJsonlTelemetry } from './helpers/telemetry.ts'
import { timeoutDir } from './helpers/timeout.ts'

describe('a run set to tmux on a machine without it, and no terminal', { timeout: 120_000 }, () => {
  it('runs its steps attached, with one warning in its progress', async ({ onTestFinished }) => {
    const project = cliProject(gated('tmux'), onTestFinished)
    project.withoutTmux()

    const { status, output } = await project.bernard(['run', 'invoices', '--foreground'])

    expect(status, output).toBe(1)
    expect(output.match(/warning: tmux is not on this machine: the steps run attached this time/g)).toHaveLength(1)
    expect(output).toContain("supervisor: 'none'")
    expect(output).toContain('ticket 01: build #1 started in invoices-01, supervisor none')
    expect(output).toContain('ticket 01  waiting on a human at review')
  })
})

describe.concurrent('the viewer resuming a step tmux ran once tmux is gone', { timeout: 120_000 }, () => {
  async function actionsOn(project: CliProject, onTestFinished: (cleanup: () => void) => void) {
    onTestFinished(() => killRunServer(project.cwd))
    const bin = join(project.root, 'viewer-bin')
    mkdirSync(bin)
    writeFileSync(join(bin, 'brew'), '#!/bin/sh\nexit 0\n')
    chmodSync(join(bin, 'brew'), 0o755)
    const argvFile = join(project.root, 'argv.txt')
    const bernard = join(project.root, 'bernard.mjs')
    writeFileSync(
      bernard,
      `import { writeFileSync } from 'node:fs'\nwriteFileSync(${JSON.stringify(argvFile)}, process.argv.slice(2).join('\\n'))\n`,
    )
    const actions = viewerActions(await loadConfig(join(project.cwd, '.factory')), {
      cwd: project.cwd,
      env: {
        PATH: `${bin}:${project.claude.bin}:${join(project.root, 'tmux-bin')}:/usr/local/bin:/usr/bin:/bin:${timeoutDir}`,
        HOME: project.root,
        CLAUDE_CODE_OAUTH_TOKEN: 'token',
      },
      adapterEnvs: [],
      createRunner: () => {
        throw new Error('the viewer starts no runner of its own')
      },
      createRecords: () => {
        throw new Error('the viewer opens no records of its own')
      },
      createRecordReads: branchRecordReads,
      createTelemetry: createJsonlTelemetry,
      createTracker: async () => undefined,
      findStranded: (_, found) => strandedAttempts(found, SUPERVISORS),
      checkRunner: async () => {},
      createRunHost: async (_, options) => checkoutHost(project.cwd, { bernard: options.bernard, env: options.env }),
      log: () => {},
      warn: () => {},
      bernard: [process.execPath, bernard],
      user: 'Alice',
      isRefusal: (error): error is Error => error instanceof Error,
    })
    return { actions, argv: () => readFileSync(argvFile, 'utf8').split('\n'), argvFile }
  }

  it('refuses the resume as stranded, naming the install, and starts no run', async (context) => {
    const project = await stoppedWhileBuilding(context, { supervisor: 'tmux' })
    project.withoutTmux()
    const { actions, argvFile } = await actionsOn(project, context.onTestFinished)

    const result = await actions.resume({ launch: 'stranded', feature: FeatureName.parse('invoices') })

    expect(result).toEqual({
      refused: expect.stringContaining('ticket 01: build #1 ran in tmux, which this machine lacks now'),
      why: 'stranded',
      install: 'brew install tmux',
    })
    expect(existsSync(argvFile)).toBe(false)
  })

  it('starts the resume with --restart-attached once the viewer chose to restart the step attached', async (context) => {
    const project = await stoppedWhileBuilding(context, { supervisor: 'tmux' })
    project.withoutTmux()
    const { actions, argv } = await actionsOn(project, context.onTestFinished)

    const result = await actions.resume({
      launch: 'restart',
      feature: FeatureName.parse('invoices'),
      restartAttached: true,
    })

    expect(result).toEqual({ started: 'invoices' })
    await vi.waitFor(() => expect(argv()).toContain('--restart-attached'), { timeout: 10_000 })
    expect(argv().slice(0, 2)).toEqual(['resume', 'invoices'])
  })
})
