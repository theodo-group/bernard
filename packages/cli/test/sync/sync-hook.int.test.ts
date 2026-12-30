import { spawn, spawnSync } from 'node:child_process'
import { chmodSync, existsSync, mkdirSync, readFileSync, symlinkSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { tempFolder } from '@bernard/testing/temp-folder'
import { describe, expect, it } from 'vitest'
import { testEnv } from '#cli-test/helpers/machine/test-env.ts'

const bin = fileURLToPath(new URL('../../../../dist/bin.mjs', import.meta.url))

const REVIEW = '.claude/skills/review/SKILL.md'

const PROMPT = '.factory/prompts/review.ts'

const promptOf = (text: string) => `export const review = ${JSON.stringify(text)}\n`

/** A synced project whose `.factory/` has no bernard installed. */
function project() {
  const root = tempFolder('factory-hook-')
  mkdirSync(join(root, '.factory/prompts'), { recursive: true })
  writeFileSync(
    join(root, '.factory/factory.config.ts'),
    `import { review } from './prompts/review.ts'\nexport default { harness: 'claude-code', project: { name: 'Acme' }, adapters: { forge: { type: 'github' } }, skills: { review: { description: 'Reviews.', prompt: review } } }\n`,
  )
  writeFileSync(join(root, PROMPT), promptOf('Run pnpm check:before.'))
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

/** Edits the prompt, as the Edit tool would. */
function editPrompt(root: string, text: string) {
  const file = join(root, PROMPT)
  writeFileSync(file, promptOf(text))
  return payload(file)
}

const payload = (file: string) =>
  JSON.stringify({ hook_event_name: 'PostToolUse', tool_name: 'Edit', tool_input: { file_path: file } })

/** The PATH of a machine with only the system's tools and this node. */
function systemPath(): string {
  const dir = tempFolder('factory-node-')
  symlinkSync(process.execPath, join(dir, 'node'))
  return testEnv({ fakes: [dir] }).PATH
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

const review = (root: string) => readFileSync(join(root, REVIEW), 'utf8')

describe('the sync hook', () => {
  it('syncs an edit of .factory/ into the files it renders', () => {
    const root = project()
    install(root)
    const result = hook(root, { input: editPrompt(root, 'Run pnpm check:after.') })
    expect(result.status, result.stderr).toBe(0)
    expect(result.stdout).toContain('file(s) in sync')
    expect(review(root)).toContain('pnpm check:after')
    const check = spawnSync(process.execPath, [bin, 'sync', '--check', '--cwd', root], { encoding: 'utf8' })
    expect(check.status, check.stderr).toBe(0)
  })

  it.each([
    ['CLAUDE_PROJECT_DIR is not set', (root: string) => hookEnv(root, { CLAUDE_PROJECT_DIR: '' })],
    ['bernard is not installed', (root: string) => hookEnv(root)],
  ])('exits 0 and syncs nothing when %s', (_, env) => {
    const root = project()
    const result = hook(root, { input: editPrompt(root, 'Run pnpm check:after.'), env: env(root) })
    expect([result.status, result.stdout, result.stderr]).toEqual([0, '', ''])
    expect(review(root)).toContain('pnpm check:before')
  })

  it('exits 0 and syncs nothing when the installed bernard cannot run: not executable, or no node', () => {
    const root = project()
    const installed = install(root)
    chmodSync(installed, 0o644)
    expect(hook(root, { input: editPrompt(root, 'Run pnpm check:after.') }).status).toBe(0)
    chmodSync(installed, 0o755)
    const shOnly = tempFolder('factory-path-')
    symlinkSync('/bin/sh', join(shOnly, 'sh'))
    expect(
      hook(root, { input: editPrompt(root, 'Run pnpm check:after.'), env: hookEnv(root, { PATH: shOnly }) }).status,
    ).toBe(0)
    expect(review(root)).toContain('pnpm check:before')
    expect(existsSync(join(root, 'calls.log'))).toBe(false)
  })

  it('exits 0 when the project deleted the script but kept its settings', () => {
    const root = project()
    install(root)
    spawnSync('rm', [join(root, '.claude/hooks/sync-factory.sh')])
    expect(hook(root, { input: editPrompt(root, 'Run pnpm check:after.') }).status).toBe(0)
  })

  it('starts no bernard for an edit whose payload does not mention .factory', () => {
    const root = project()
    install(root)
    const result = hook(root, { input: payload(join(root, 'src/index.ts')) })
    expect([result.status, result.stdout]).toEqual([0, ''])
    expect(existsSync(join(root, 'calls.log'))).toBe(false)
  })

  it.each([
    ['a sibling of .factory/', '.factory-old/prompts/review.ts'],
    ['the installed factory', '.factory/node_modules/@theodo/bernard/package.json'],
    ['a path that climbs out of .factory/', '.factory/../src/index.ts'],
  ])('syncs nothing for an edit of %s', (_, file) => {
    const root = project()
    install(root)
    writeFileSync(join(root, PROMPT), promptOf('Run pnpm check:after.'))
    const result = hook(root, { input: payload(join(root, file)) })
    expect([result.status, result.stdout]).toEqual([0, ''])
    expect(review(root)).toContain('pnpm check:before')
  })

  it('exits 2 with the reason when the edit breaks the overlay, so that the session reads it', () => {
    const root = project()
    install(root)
    writeFileSync(join(root, PROMPT), 'export const review = 42\n')
    const result = hook(root, { input: payload(join(root, PROMPT)) })
    expect(result.status).toBe(2)
    expect(result.stderr).toContain('a prompt, built with definePrompt, or text')
    expect(review(root)).toContain('pnpm check:before')
  })

  it('tells the session of the changelog on the first edit after an upgrade, and not on the next', () => {
    const root = project()
    install(root)
    const lock = join(root, '.factory/factory.lock.json')
    writeFileSync(lock, JSON.stringify({ ...JSON.parse(readFileSync(lock, 'utf8')), factoryVersion: '0.0.1' }))
    const first = hook(root, { input: editPrompt(root, 'Run pnpm check:first.') })
    expect(first.status, first.stderr).toBe(0)
    expect(JSON.parse(first.stdout)).toEqual({
      hookSpecificOutput: {
        hookEventName: 'PostToolUse',
        additionalContext: expect.stringContaining('.factory/node_modules/@theodo/bernard/CHANGELOG.md'),
      },
    })
    expect(hook(root, { input: editPrompt(root, 'Run pnpm check:next.') }).stdout).not.toContain('CHANGELOG.md')
  })

  it('leaves the generated files in step with the last of parallel edits', async () => {
    const root = project()
    install(root)
    const first = editPrompt(root, 'Run pnpm check:first.')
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
    const last = editPrompt(root, 'Run pnpm check:last.')
    expect(await Promise.all([...runs, run(last)])).toEqual([0, 0, 0, 0])
    expect(review(root)).toContain('pnpm check:last')
    const check = spawnSync(process.execPath, [bin, 'sync', '--check', '--cwd', root], { encoding: 'utf8' })
    expect(check.status, check.stderr).toBe(0)
  })
})
