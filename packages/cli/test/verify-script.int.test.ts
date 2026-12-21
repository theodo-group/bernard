import { execFileSync, spawnSync } from 'node:child_process'
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { describe, expect, it, onTestFinished } from 'vitest'

const VERIFY = join(import.meta.dirname, '../../../.factory/scripts/verify')
const HANDOFF_DIR = 'docs/features/invoices/.pipeline/02/verify-1'
const CHECKS_SLOT = [
  '`pnpm lint`, `pnpm typecheck` and `pnpm test`.',
  'If relevant, also run `pnpm test:int <file-path>`.',
  '',
].join('\n')

interface Demo {
  command: string
  proves: string
  needs: string[]
}

function workingCopy(slot = CHECKS_SLOT) {
  const cwd = realpathSync(mkdtempSync(join(tmpdir(), 'verify-')))
  onTestFinished(() => rmSync(cwd, { recursive: true, force: true }))
  const bin = join(cwd, 'bin')
  mkdirSync(bin)
  symlinkSync(execFileSync('bash', ['-c', 'command -v bash'], { encoding: 'utf8' }).trim(), join(bin, 'bash'))
  script(join(bin, 'pnpm'), 'echo "$*" >> "$PNPM_LOG"\n[ "$1" != "$RED_CHECK" ]')
  mkdirSync(join(cwd, '.factory/slots'), { recursive: true })
  writeFileSync(join(cwd, '.factory/slots/checks.command.md'), slot)
  mkdirSync(join(cwd, HANDOFF_DIR), { recursive: true })
  return { cwd, bin }
}

function script(file: string, body: string) {
  mkdirSync(dirname(file), { recursive: true })
  writeFileSync(file, `#!/bin/sh\n${body}\n`)
  chmodSync(file, 0o755)
}

function writeHandoff(cwd: string, { write, content }: { write: string; content: string }) {
  const dir = join(cwd, dirname(HANDOFF_DIR), write)
  mkdirSync(dir, { recursive: true })
  writeFileSync(join(dir, 'handoff.json'), content)
}

const handoffOf = (demos: Demo[]) => JSON.stringify({ demos, answers: [] })

function demo(cwd: string, { name, code, needs = [] }: { name: string; code: number; needs?: string[] }): Demo {
  script(join(cwd, `demo/scripts/${name}.sh`), `: > "$PWD/${name}.ran"\nexit ${code}`)
  return { command: `demo/scripts/${name}.sh`, proves: `${name} works`, needs }
}

function verify(
  cwd: string,
  {
    bin,
    env = {},
    handoffDir = HANDOFF_DIR,
  }: { bin: string; env?: Record<string, string>; handoffDir?: string | null },
) {
  const request = join(cwd, 'request.json')
  writeFileSync(
    request,
    JSON.stringify({
      feature: 'invoices',
      ticket: '02',
      step: 'verify',
      ...(handoffDir === null ? {} : { handoffDir }),
    }),
  )
  const { status, stderr } = spawnSync(process.execPath, [VERIFY], {
    cwd,
    encoding: 'utf8',
    env: {
      PATH: bin,
      BERNARD_REQUEST: request,
      BERNARD_HANDOFF_DIR: join(cwd, HANDOFF_DIR),
      PNPM_LOG: join(cwd, 'pnpm.log'),
      ...env,
    },
  })
  const resultFile = join(cwd, HANDOFF_DIR, 'result.json')
  const result = existsSync(resultFile) ? JSON.parse(readFileSync(resultFile, 'utf8')) : undefined
  return { status, stderr, result }
}

const passedChecks = [
  { kind: 'check', name: 'pnpm lint', state: 'passed' },
  { kind: 'check', name: 'pnpm typecheck', state: 'passed' },
  { kind: 'check', name: 'pnpm test', state: 'passed' },
]

describe('the verify script', () => {
  it('runs every demo after a red check, and fails with the check failed and each demo’s result', () => {
    const { cwd, bin } = workingCopy()
    writeHandoff(cwd, {
      write: 'write-1',
      content: handoffOf([demo(cwd, { name: 'first', code: 0 }), demo(cwd, { name: 'second', code: 0 })]),
    })

    const { status, result } = verify(cwd, { bin, env: { RED_CHECK: 'typecheck' } })

    expect(status).toBe(1)
    expect(result).toEqual({
      failureClass: 'verify-red',
      error: 'verify is red: check `pnpm typecheck` failed',
      handoff: {
        results: [
          { kind: 'check', name: 'pnpm lint', state: 'passed' },
          { kind: 'check', name: 'pnpm typecheck', state: 'failed', reason: '`pnpm typecheck` exited with 1' },
          { kind: 'check', name: 'pnpm test', state: 'passed' },
          { kind: 'demo', name: 'demo/scripts/first.sh', state: 'passed' },
          { kind: 'demo', name: 'demo/scripts/second.sh', state: 'passed' },
        ],
      },
    })
    expect(existsSync(join(cwd, 'first.ran'))).toBe(true)
    expect(existsSync(join(cwd, 'second.ran'))).toBe(true)
  })

  it('runs the demo after a failing one, and fails with the checks’ results too', () => {
    const { cwd, bin } = workingCopy()
    writeHandoff(cwd, {
      write: 'write-1',
      content: handoffOf([demo(cwd, { name: 'broken', code: 3 }), demo(cwd, { name: 'sound', code: 0 })]),
    })

    const { status, result } = verify(cwd, { bin })

    expect(status).toBe(1)
    expect(result).toEqual({
      failureClass: 'verify-red',
      error: 'verify is red: demo `demo/scripts/broken.sh` failed',
      handoff: {
        results: [
          ...passedChecks,
          {
            kind: 'demo',
            name: 'demo/scripts/broken.sh',
            state: 'failed',
            reason: '`demo/scripts/broken.sh` exited with 3',
          },
          { kind: 'demo', name: 'demo/scripts/sound.sh', state: 'passed' },
        ],
      },
    })
    expect(existsSync(join(cwd, 'sound.ran'))).toBe(true)
  })

  function notRun({
    name,
    needs,
    env,
    fakes,
  }: {
    name: string
    needs: string[]
    env?: Record<string, string>
    fakes?: Record<string, string>
  }) {
    const { cwd, bin } = workingCopy()
    for (const [fake, body] of Object.entries(fakes ?? {})) {
      script(join(bin, fake), body)
    }
    writeHandoff(cwd, { write: 'write-1', content: handoffOf([demo(cwd, { name, code: 0, needs })]) })
    const { status, result } = verify(cwd, { bin, env: env ?? {} })
    return { cwd, status, result, demoResult: result.handoff.results[3] }
  }

  it('leaves a demo whose docker is not on PATH not run, with its reason, and passes', () => {
    const { cwd, status, demoResult } = notRun({ name: 'in-docker', needs: ['docker'] })

    expect(status).toBe(0)
    expect(demoResult).toEqual({
      kind: 'demo',
      name: 'demo/scripts/in-docker.sh',
      state: 'not-run',
      reason: 'needs docker: `docker` is not on PATH',
    })
    expect(existsSync(join(cwd, 'in-docker.ran'))).toBe(false)
  })

  it('leaves a demo whose probe command exits non-zero not run, with its exit code', () => {
    const { cwd, status, demoResult } = notRun({ name: 'in-docker', needs: ['docker'], fakes: { docker: 'exit 1' } })

    expect(status).toBe(0)
    expect(demoResult.reason).toBe('needs docker: `docker info` exited with 1')
    expect(demoResult.state).toBe('not-run')
    expect(existsSync(join(cwd, 'in-docker.ran'))).toBe(false)
  })

  it('leaves a demo whose coder is not logged in not run', () => {
    const { cwd, demoResult } = notRun({ name: 'on-coder', needs: ['coder'], fakes: { coder: 'exit 1' } })

    expect(demoResult.reason).toBe('needs coder: `coder whoami` exited with 1')
    expect(demoResult.state).toBe('not-run')
    expect(existsSync(join(cwd, 'on-coder.ran'))).toBe(false)
  })

  it('leaves a demo whose claude-token is empty not run, with its reason', () => {
    const { cwd, demoResult } = notRun({
      name: 'with-claude',
      needs: ['claude-token'],
      env: { CLAUDE_CODE_OAUTH_TOKEN: '' },
    })

    expect(demoResult).toEqual({
      kind: 'demo',
      name: 'demo/scripts/with-claude.sh',
      state: 'not-run',
      reason: 'needs claude-token: CLAUDE_CODE_OAUTH_TOKEN is not set',
    })
    expect(existsSync(join(cwd, 'with-claude.ran'))).toBe(false)
  })

  it('runs a demo whose needs are met', () => {
    const { cwd, status, demoResult } = notRun({
      name: 'with-copilot',
      needs: ['copilot-token', 'coder'],
      env: { COPILOT_GITHUB_TOKEN: 'a-token' },
      fakes: { coder: 'exit 0' },
    })

    expect(status).toBe(0)
    expect(demoResult).toEqual({ kind: 'demo', name: 'demo/scripts/with-copilot.sh', state: 'passed' })
    expect(existsSync(join(cwd, 'with-copilot.ran'))).toBe(true)
  })

  it('runs a demo needing chromium when the browsers folder holds one', () => {
    const browsers = mkdtempSync(join(tmpdir(), 'browsers-'))
    onTestFinished(() => rmSync(browsers, { recursive: true, force: true }))
    mkdirSync(join(browsers, 'chromium-1234'))

    const { cwd, demoResult } = notRun({
      name: 'in-browser',
      needs: ['chromium'],
      env: { PLAYWRIGHT_BROWSERS_PATH: browsers },
    })

    expect(demoResult.state).toBe('passed')
    expect(existsSync(join(cwd, 'in-browser.ran'))).toBe(true)
  })

  it('leaves a demo needing chromium not run when Playwright is not installed', () => {
    const browsers = mkdtempSync(join(tmpdir(), 'browsers-'))
    onTestFinished(() => rmSync(browsers, { recursive: true, force: true }))

    const { cwd, demoResult } = notRun({
      name: 'in-browser',
      needs: ['chromium'],
      env: { PLAYWRIGHT_BROWSERS_PATH: browsers },
    })

    expect(demoResult.state).toBe('not-run')
    expect(demoResult.reason).toMatch(/^needs chromium: Playwright's Chromium is not installed/)
    expect(existsSync(join(cwd, 'in-browser.ran'))).toBe(false)
  })

  it('leaves a demo with a need outside the enum not run, without crashing', () => {
    const { cwd, status, demoResult } = notRun({ name: 'typo', needs: ['dokcer'] })

    expect(status).toBe(0)
    expect(demoResult.reason).toBe('needs dokcer: not a need verify knows')
    expect(demoResult.state).toBe('not-run')
    expect(existsSync(join(cwd, 'typo.ran'))).toBe(false)
  })

  it('leaves a demo with a need named like an inherited property not run, without crashing', () => {
    const { status, demoResult } = notRun({ name: 'proto', needs: ['__proto__'] })

    expect(status).toBe(0)
    expect(demoResult.reason).toBe('needs __proto__: not a need verify knows')
  })

  it('reports a demo whose inner binary is missing as exited with 127', () => {
    const { cwd, bin } = workingCopy()
    script(join(cwd, 'demo/scripts/calls.sh'), 'missing-binary')
    writeHandoff(cwd, {
      write: 'write-1',
      content: handoffOf([{ command: 'demo/scripts/calls.sh', proves: 'it calls', needs: [] }]),
    })

    const { status, result } = verify(cwd, { bin })

    expect(status).toBe(1)
    expect(result.handoff.results[3].reason).toBe('`demo/scripts/calls.sh` exited with 127')
  })

  it('runs the demos of the latest write handoff', () => {
    const { cwd, bin } = workingCopy()
    writeHandoff(cwd, { write: 'write-2', content: handoffOf([demo(cwd, { name: 'stale', code: 0 })]) })
    writeHandoff(cwd, { write: 'write-10', content: handoffOf([demo(cwd, { name: 'latest', code: 0 })]) })

    const { status, result } = verify(cwd, { bin })

    expect(status).toBe(0)
    expect(result.handoff.results.filter(({ kind }: { kind: string }) => kind === 'demo')).toEqual([
      { kind: 'demo', name: 'demo/scripts/latest.sh', state: 'passed' },
    ])
    expect(existsSync(join(cwd, 'stale.ran'))).toBe(false)
  })

  it('fails on a missing write handoff, and still runs the checks', () => {
    const { cwd, bin } = workingCopy()

    const { status, result } = verify(cwd, { bin })

    expect(status).toBe(1)
    expect(result).toEqual({
      failureClass: 'verify-red',
      error: 'verify is red: check `write handoff` failed',
      handoff: {
        results: [
          {
            kind: 'check',
            name: 'write handoff',
            state: 'failed',
            reason: `no write-<n> directory next to verify-1 in ${join(cwd, dirname(HANDOFF_DIR))}`,
          },
          ...passedChecks,
        ],
      },
    })
  })

  it('fails on a write directory that holds no handoff', () => {
    const { cwd, bin } = workingCopy()
    mkdirSync(join(cwd, dirname(HANDOFF_DIR), 'write-1'))

    const { status, result } = verify(cwd, { bin })

    expect(status).toBe(1)
    expect(result.handoff.results[0]).toEqual({
      kind: 'check',
      name: 'write handoff',
      state: 'failed',
      reason: expect.stringMatching(/write-1\/handoff\.json does not exist$/),
    })
  })

  it('fails on a request that names no handoff directory', () => {
    const { cwd, bin } = workingCopy()

    const { status, result } = verify(cwd, { bin, handoffDir: null })

    expect(status).toBe(1)
    expect(result.handoff.results[0]).toEqual({
      kind: 'check',
      name: 'write handoff',
      state: 'failed',
      reason: 'the request names no handoffDir',
    })
  })

  it('fails on a write handoff that is not JSON', () => {
    const { cwd, bin } = workingCopy()
    writeHandoff(cwd, { write: 'write-1', content: '{ "demos": [' })

    const { status, result } = verify(cwd, { bin })

    expect(status).toBe(1)
    expect(result.handoff.results[0]).toEqual({
      kind: 'check',
      name: 'write handoff',
      state: 'failed',
      reason: expect.stringMatching(/write-1\/handoff\.json is not JSON: /),
    })
  })

  it('fails on a write handoff whose demos have no command', () => {
    const { cwd, bin } = workingCopy()
    writeHandoff(cwd, {
      write: 'write-1',
      content: JSON.stringify({ demos: [{ proves: 'it works', needs: [] }], answers: [] }),
    })

    const { status, result } = verify(cwd, { bin })

    expect(status).toBe(1)
    expect(result.handoff.results[0]).toEqual({
      kind: 'check',
      name: 'write handoff',
      state: 'failed',
      reason: expect.stringMatching(/write-1\/handoff\.json has no valid `demos`/),
    })
  })

  it('runs the checks of the slot, never its placeholder form', () => {
    const { cwd, bin } = workingCopy()
    writeHandoff(cwd, { write: 'write-1', content: handoffOf([]) })

    verify(cwd, { bin })

    expect(readFileSync(join(cwd, 'pnpm.log'), 'utf8')).toBe('lint\ntypecheck\ntest\n')
  })

  it('blocks loudly on a checks slot that names no pnpm command', () => {
    const { cwd, bin } = workingCopy('Run `pnpm test:int <file-path>` and `make check`.\n')
    writeHandoff(cwd, { write: 'write-1', content: handoffOf([demo(cwd, { name: 'never', code: 0 })]) })

    const { status, stderr, result } = verify(cwd, { bin })

    expect(status).toBe(75)
    expect(stderr).toBe('.factory/slots/checks.command.md names no `pnpm` command: verify has no check to run\n')
    expect(result).toEqual({
      error: '.factory/slots/checks.command.md names no `pnpm` command: verify has no check to run',
    })
    expect(existsSync(join(cwd, 'never.ran'))).toBe(false)
    expect(existsSync(join(cwd, 'pnpm.log'))).toBe(false)
  })
})
