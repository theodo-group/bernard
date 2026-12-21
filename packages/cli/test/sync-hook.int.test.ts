import { spawn, spawnSync } from 'node:child_process'
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const bin = fileURLToPath(new URL('../../../dist/bin.mjs', import.meta.url))

const VALIDATE = '.claude/skills/validate/SKILL.md'

/** A synced project whose `.factory/` has no bernard installed. */
function project() {
  const root = mkdtempSync(join(tmpdir(), 'factory-hook-'))
  mkdirSync(join(root, '.factory/slots'), { recursive: true })
  writeFileSync(
    join(root, '.factory/factory.config.ts'),
    `export default { harness: 'claude-code', project: { name: 'Acme' }, adapters: { forge: { type: 'github' } }, defaultPipeline: 'main' }\n`,
  )
  writeFileSync(
    join(root, '.factory/pipelines.ts'),
    `export default { pipelines: { main: { upstream: { start: 'plan', steps: { plan: { interactive: true, onPass: 'tickets' }, tickets: { onPass: 'DELIVER' } } }, downstream: { start: 'wrap-up', steps: { 'wrap-up': { skill: 'report', onPass: 'DONE' } } }, delivery: { graphs: { ticket: { start: 'implement', steps: { implement: { onPass: 'report' }, report: { onPass: 'DONE' } } } } } } } }\n`,
  )
  writeFileSync(join(root, '.factory/slots/checks.command.md'), '`pnpm check:before`')
  const synced = spawnSync(process.execPath, [bin, 'sync', '--cwd', root], { encoding: 'utf8' })
  expect(synced.status, synced.stderr).toBe(0)
  return root
}

/** Installs a bernard that runs this checkout's and logs each call to `calls.log`. */
function install(root: string) {
  const path = join(root, '.factory/node_modules/.bin/bernard')
  mkdirSync(dirname(path), { recursive: true })
  writeFileSync(path, `#!/bin/sh\necho "$@" >> "${root}/calls.log"\nexec "${process.execPath}" "${bin}" "$@"\n`)
  chmodSync(path, 0o755)
  return path
}

/** Edits the slot, as the Edit tool would. */
function editSlot(root: string, text: string) {
  const file = join(root, '.factory/slots/checks.command.md')
  writeFileSync(file, text)
  return payload(file)
}

const payload = (file: string) =>
  JSON.stringify({ hook_event_name: 'PostToolUse', tool_name: 'Edit', tool_input: { file_path: file } })

/** The PATH of a machine with only the system's tools and this node. */
function systemPath(): string {
  const dir = mkdtempSync(join(tmpdir(), 'factory-node-'))
  symlinkSync(process.execPath, join(dir, 'node'))
  return `${dir}:/usr/bin:/bin`
}

const hookEnv = (root: string, env: Record<string, string> = {}) => ({
  PATH: systemPath(),
  CLAUDE_PROJECT_DIR: root,
  ...env,
})

/** The command sync wrote in `.claude/settings.json` for the edits. */
function hookCommand(root: string): string {
  const settings = JSON.parse(readFileSync(join(root, '.claude/settings.json'), 'utf8'))
  const [group] = settings.hooks.PostToolUse
  expect(group.matcher).toBe('Edit|Write|MultiEdit|NotebookEdit')
  return group.hooks[0].command
}

/** Runs the hook as Claude Code does: its command in a shell, the payload on stdin. */
function hook(root: string, { input, env = hookEnv(root) }: { input: string; env?: ReturnType<typeof hookEnv> }) {
  return spawnSync('/bin/sh', ['-c', hookCommand(root)], { input, env, encoding: 'utf8' })
}

const validate = (root: string) => readFileSync(join(root, VALIDATE), 'utf8')

describe('the sync hook', () => {
  it('syncs an edit of .factory/ into the files it renders', () => {
    const root = project()
    install(root)
    const result = hook(root, { input: editSlot(root, '`pnpm check:after`') })
    expect(result.status, result.stderr).toBe(0)
    expect(result.stdout).toContain('file(s) in sync')
    expect(validate(root)).toContain('pnpm check:after')
    const check = spawnSync(process.execPath, [bin, 'sync', '--check', '--cwd', root], { encoding: 'utf8' })
    expect(check.status, check.stderr).toBe(0)
  })

  it.each([
    ['CLAUDE_PROJECT_DIR is not set', (root: string) => hookEnv(root, { CLAUDE_PROJECT_DIR: '' })],
    ['bernard is not installed', (root: string) => hookEnv(root)],
  ])('exits 0 and syncs nothing when %s', (_, env) => {
    const root = project()
    const result = hook(root, { input: editSlot(root, '`pnpm check:after`'), env: env(root) })
    expect([result.status, result.stdout, result.stderr]).toEqual([0, '', ''])
    expect(validate(root)).toContain('pnpm check:before')
  })

  it('exits 0 and syncs nothing when the installed bernard cannot run: not executable, or no node', () => {
    const root = project()
    const installed = install(root)
    chmodSync(installed, 0o644)
    expect(hook(root, { input: editSlot(root, '`pnpm check:after`') }).status).toBe(0)
    chmodSync(installed, 0o755)
    const shOnly = mkdtempSync(join(tmpdir(), 'factory-path-'))
    symlinkSync('/bin/sh', join(shOnly, 'sh'))
    expect(
      hook(root, { input: editSlot(root, '`pnpm check:after`'), env: hookEnv(root, { PATH: shOnly }) }).status,
    ).toBe(0)
    expect(validate(root)).toContain('pnpm check:before')
    expect(existsSync(join(root, 'calls.log'))).toBe(false)
  })

  it('exits 0 when the project deleted the script but kept its settings', () => {
    const root = project()
    install(root)
    spawnSync('rm', [join(root, '.claude/hooks/sync-factory.sh')])
    expect(hook(root, { input: editSlot(root, '`pnpm check:after`') }).status).toBe(0)
  })

  it('starts no bernard for an edit whose payload does not mention .factory', () => {
    const root = project()
    install(root)
    const result = hook(root, { input: payload(join(root, 'src/index.ts')) })
    expect([result.status, result.stdout]).toEqual([0, ''])
    expect(existsSync(join(root, 'calls.log'))).toBe(false)
  })

  it.each([
    ['a sibling of .factory/', '.factory-old/slots/checks.command.md'],
    ['the installed factory', '.factory/node_modules/@theodo/bernard/package.json'],
    ['a path that climbs out of .factory/', '.factory/../src/index.ts'],
  ])('syncs nothing for an edit of %s', (_, file) => {
    const root = project()
    install(root)
    writeFileSync(join(root, '.factory/slots/checks.command.md'), '`pnpm check:after`')
    const result = hook(root, { input: payload(join(root, file)) })
    expect([result.status, result.stdout]).toEqual([0, ''])
    expect(validate(root)).toContain('pnpm check:before')
  })

  it('exits 2 with the reason when the edit breaks the overlay, so that the session reads it', () => {
    const root = project()
    install(root)
    writeFileSync(join(root, '.factory/slots/no.such.slot.md'), 'x')
    const result = hook(root, { input: payload(join(root, '.factory/slots/no.such.slot.md')) })
    expect(result.status).toBe(2)
    expect(result.stderr).toContain('no template declares slot "no.such.slot"')
    expect(validate(root)).toContain('pnpm check:before')
  })

  it('leaves the generated files in step with the last of parallel edits', async () => {
    const root = project()
    install(root)
    const first = editSlot(root, '`pnpm check:first`')
    const run = (input: string) =>
      new Promise<number | null>((done) => {
        const child = spawn('/bin/sh', ['-c', hookCommand(root)], {
          env: hookEnv(root),
          stdio: ['pipe', 'ignore', 'ignore'],
        })
        child.on('close', done)
        child.stdin.end(input)
      })
    const runs = [run(first), run(first), run(first)]
    const last = editSlot(root, '`pnpm check:last`')
    expect(await Promise.all([...runs, run(last)])).toEqual([0, 0, 0, 0])
    expect(validate(root)).toContain('pnpm check:last')
    const check = spawnSync(process.execPath, [bin, 'sync', '--check', '--cwd', root], { encoding: 'utf8' })
    expect(check.status, check.stderr).toBe(0)
  })
})
