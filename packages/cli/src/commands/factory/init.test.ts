import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { tempFolder } from '@bernard/testing/temp-folder'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { Cli } from '#cli/commands/line/cli.ts'
import { parseCommandLine } from '#cli/commands/line/command-line.ts'
import { runInit } from './init.ts'

const unwired = () => {
  throw new Error('init wires nothing')
}

const wiring: Cli['wiring'] = {
  createRunner: unwired,
  createRecords: unwired,
  createTelemetry: unwired,
  createRecordReads: unwired,
  checkRunner: unwired,
  createRunHost: unwired,
  createWorkspaceSlots: unwired,
  findStranded: unwired,
  createTracker: unwired,
  createForge: unwired,
  auditors: [],
  mirrorRuns: unwired,
  findRunArchive: unwired,
  adapterEnvs: [],
  isRefusal: (error): error is Error => error instanceof Error,
}

async function printed({ harness, forge, cwd = project() }: { harness: string; forge: string; cwd?: string }) {
  const log = vi.spyOn(console, 'log').mockImplementation(() => {})
  const { values } = parseCommandLine(['--harness', harness, '--forge', forge, '--name', 'Acme'])
  await runInit({ values, cwd, cwdFlags: [], wiring })
  return log.mock.calls.flat().join('\n')
}

const project = () => tempFolder('factory-init-')

afterEach(() => {
  vi.restoreAllMocks()
})

describe('what bernard init prints about the maintenance', () => {
  it('names the workflow it wrote, and the secrets to add', async () => {
    const output = await printed({ harness: 'claude-code', forge: 'github' })
    expect(output).toContain('✓ .github/workflows/maintenance.yml written')
    expect(output).toContain('BERNARD_GH_TOKEN, CLAUDE_CODE_OAUTH_TOKEN or ANTHROPIC_API_KEY')
  })

  it('says it left the workflow the project has', async () => {
    const cwd = project()
    mkdirSync(join(cwd, '.github/workflows'), { recursive: true })
    writeFileSync(join(cwd, '.github/workflows/maintenance.yml'), 'mine')
    const output = await printed({ harness: 'claude-code', forge: 'github', cwd })
    expect(output).toContain('.github/workflows/maintenance.yml exists already: left as it is')
    expect(output).not.toContain('secrets')
  })

  it('says nothing of it on a forge it writes no workflow for', async () => {
    expect(await printed({ harness: 'claude-code', forge: 'gitlab' })).not.toContain('maintenance')
  })
})
