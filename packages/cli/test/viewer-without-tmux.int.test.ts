import { chmodSync, existsSync, mkdirSync, readFileSync, realpathSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { FeatureName } from '@bernard/contracts/ids'
import { describe, expect, it, vi } from 'vitest'
import { localRunHost } from '#cli/adapters/local/run-host.ts'
import { loadConfig } from '#cli/config.ts'
import { viewerActions } from '#cli/viewer/actions.ts'
import { branchRecordReads, branchRecords } from './helpers/branch-records.ts'
import { cliProject } from './helpers/cli-project.ts'
import { gated } from './helpers/stopped-run.ts'
import { createJsonlTelemetry } from './helpers/telemetry.ts'

describe('the viewer on a machine without tmux, with the local runner kept by no supervisor', {
  timeout: 60_000,
}, () => {
  it('drives the run in a process of its own in the checkout', async ({ onTestFinished }) => {
    const project = cliProject(gated('none'), onTestFinished)
    const noTmux = join(project.root, 'no-tmux')
    mkdirSync(noTmux)
    writeFileSync(join(noTmux, 'tmux'), '#!/bin/sh\nexit 1\n')
    chmodSync(join(noTmux, 'tmux'), 0o755)
    const argvFile = join(project.root, 'argv.txt')
    const bernard = join(project.root, 'bernard.mjs')
    writeFileSync(
      bernard,
      `import { writeFileSync } from 'node:fs'\nwriteFileSync(${JSON.stringify(argvFile)}, [process.cwd(), ...process.argv.slice(2)].join('\\n'))\n`,
    )
    const env = { PATH: `${noTmux}:/usr/local/bin:/usr/bin:/bin`, HOME: project.root, CLAUDE_CODE_OAUTH_TOKEN: 'token' }
    const actions = viewerActions(await loadConfig(join(project.cwd, '.factory')), {
      cwd: project.cwd,
      env,
      adapterEnvs: [],
      createRunner: () => {
        throw new Error('the viewer starts no runner of its own')
      },
      createRecords: branchRecords,
      createTelemetry: createJsonlTelemetry,
      createRecordReads: branchRecordReads,
      createTracker: async () => undefined,
      findStranded: async () => [],
      checkRunner: async () => {},
      createRunHost: async (_, options) =>
        localRunHost({ supervisor: 'none' }, { root: project.cwd, bernard: options.bernard, env }),
      log: () => {},
      warn: () => {},
      bernard: [process.execPath, bernard],
      user: 'Alice',
      isRefusal: (error): error is Error => error instanceof Error,
    })

    const result = await actions.run({ launch: 'local', feature: FeatureName.parse('invoices'), fresh: false })

    expect(result).toEqual({ started: 'invoices' })
    await vi.waitFor(() => expect(existsSync(argvFile)).toBe(true), { timeout: 10_000 })
    expect(readFileSync(argvFile, 'utf8').split('\n')).toEqual([
      realpathSync(project.cwd),
      'run',
      'invoices',
      '--foreground',
      '--checked',
    ])
  })
})
