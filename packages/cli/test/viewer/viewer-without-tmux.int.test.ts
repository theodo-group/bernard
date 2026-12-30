import { chmodSync, mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { FeatureName } from '@bernard/contracts/ids'
import { describe, expect, it } from 'vitest'
import { localRunHost } from '#cli/adapters/local/run-host.ts'
import { loadConfig } from '#cli/config.ts'
import { viewerActions } from '#cli/viewer/actions.ts'
import { SUPERVISORS } from '#cli-test/helpers/machine/supervisors.ts'
import { cliProject } from '#cli-test/helpers/projects/cli-project.ts'
import { branchRecordReads, branchRecords } from '#cli-test/helpers/records/branch-records.ts'
import { createJsonlTelemetry } from '#cli-test/helpers/records/telemetry.ts'
import { written } from '#cli-test/helpers/runs/changes.ts'
import { gated } from '#cli-test/helpers/runs/stopped-run.ts'
import { createWorkspaceSlots } from '#cli-test/helpers/runs/workspace-slots.ts'

describe('the viewer on a machine without tmux, with the local runner', () => {
  it.for(['none', 'tmux'] as const)(
    'drives the run in a process of its own in the checkout, supervisor %s',
    async (supervisor, { onTestFinished }) => {
      const project = cliProject(gated(supervisor), onTestFinished)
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
      const env = { ...project.env, PATH: `${noTmux}:${project.env.PATH}` }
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
        createWorkspaceSlots,
        closing: new AbortController().signal,
        checkRunner: async () => {},
        createRunHost: async (_, options) =>
          localRunHost({ supervisor }, { root: project.cwd, bernard: options.bernard, env, supervisors: SUPERVISORS }),
        log: () => {},
        warn: () => {},
        bernard: [process.execPath, bernard],
        user: 'Alice',
        isRefusal: (error): error is Error => error instanceof Error,
      })

      const result = await actions.run({ launch: 'local', feature: FeatureName.parse('invoices'), fresh: false })

      expect(result).toEqual({ started: 'invoices' })
      expect((await written(argvFile)).split('\n')).toEqual([
        project.cwd,
        'run',
        'invoices',
        '--foreground',
        '--checked',
      ])
    },
  )
})
