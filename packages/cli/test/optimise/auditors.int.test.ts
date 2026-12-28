import { chmodSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { tempFolder } from '@bernard/testing/temp-folder'
import { afterEach, beforeEach, expect, it } from 'vitest'
import { npmAuditor } from '#cli/adapters/npm/audit.ts'
import { pnpmAuditor } from '#cli/adapters/pnpm/audit.ts'
import { audit } from '#cli/maintenance/audit.ts'
import { testEnv } from '#cli-test/helpers/machine/test-env.ts'

let cwd: string
let env: Record<string, string>

beforeEach(() => {
  cwd = tempFolder('auditors-')
  env = testEnv({ fakes: [cwd] })
})
afterEach(() => rmSync(cwd, { recursive: true, force: true }))

// The audits exit 1 when they find an advisory.
function fake(tool: string, report: unknown) {
  writeFileSync(join(cwd, `${tool}.json`), JSON.stringify(report))
  writeFileSync(join(cwd, tool), `#!/bin/sh\ncat '${join(cwd, `${tool}.json`)}'\nexit 1\n`)
  chmodSync(join(cwd, tool), 0o755)
}

const published = { severity: 'high', title: 'A flaw', url: 'https://advisories.test/1' }

it('reads the advisories of pnpm, with the direct dependencies that bring them', async () => {
  const minimist = {
    ...published,
    module_name: 'minimist',
    findings: [{ paths: ['.>mkdirp>minimist', 'api>mkdirp>minimist'] }],
  }
  fake('pnpm', {
    advisories: {
      1: { ...minimist, patched_versions: '>=0.2.1' },
      2: { ...minimist, patched_versions: '<0.0.0' },
    },
  })
  expect(await pnpmAuditor.audit({ cwd, env })).toEqual([
    { ...published, package: 'minimist', fix: 'minimist >=0.2.1', broughtBy: ['mkdirp'] },
    { ...published, package: 'minimist', broughtBy: ['mkdirp'] },
  ])
})

it('reads the advisories of npm, with the direct dependencies that bring them', async () => {
  const fixAvailable = { name: 'mkdirp', version: '1.0.4', isSemVerMajor: true }
  fake('npm', {
    vulnerabilities: {
      minimist: {
        name: 'minimist',
        isDirect: false,
        via: [{ ...published, range: '<0.2.1' }],
        effects: ['mkdirp'],
        fixAvailable,
      },
      mkdirp: { name: 'mkdirp', isDirect: true, via: ['minimist'], effects: [], fixAvailable },
    },
  })
  expect(await npmAuditor.audit({ cwd, env })).toEqual([
    { ...published, package: 'minimist', fix: 'mkdirp 1.0.4 (major)', broughtBy: ['mkdirp'] },
  ])
})

it("reads the project's own audit command instead of the lockfiles", async () => {
  fake('pnpm', { advisories: {} })
  const command = `echo '${JSON.stringify([{ ...published, package: 'django' }])}'`
  const found = await audit({ cwd, env, command, files: ['pnpm-lock.yaml'], auditors: [pnpmAuditor] })
  expect(found).toEqual({ advisories: [{ ...published, package: 'django', broughtBy: [] }], notAudited: [] })
})

it.each([
  { command: 'echo down >&2; exit 3', reason: 'it exited 3: down' },
  { command: 'echo no', reason: 'is not JSON' },
])('does not take `$command` for a clean audit', async ({ command, reason }) => {
  const { notAudited } = await audit({ cwd, env, command, files: [], auditors: [] })
  expect(notAudited).toEqual([{ what: command, reason: expect.stringContaining(reason) }])
})

it('says that a project without a known lockfile was not audited', async () => {
  const { notAudited } = await audit({ cwd, env, command: undefined, files: ['go.sum'], auditors: [npmAuditor] })
  expect(notAudited).toEqual([expect.objectContaining({ reason: expect.stringContaining('maintenance.audit') })])
})
