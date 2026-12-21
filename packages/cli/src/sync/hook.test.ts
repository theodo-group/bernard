import { mkdirSync, mkdtempSync, readFileSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { syncOnEdit } from './hook.ts'

const configOf = (skill: string) =>
  `export default { harness: 'claude-code', project: { name: 'Acme' }, adapters: { forge: { type: 'github' } }, skills: { ${skill}: { description: 'Does ${skill}.', prompt: 'Run ${skill}.' } } }\n`

const CONFIG = configOf('review')

const PROMPT = `export const extra = 'Run extra.'\n`

const PIPELINES = `export default { pipelines: { main: { delivery: { graphs: { ticket: { start: 'review', steps: { review: { prompt: 'Review.', onPass: 'report' }, report: { prompt: 'Report.', onPass: 'DONE' } } } } } } } }\n`

const CONFIG_FILE = '.factory/factory.config.ts'

const PIPELINES_FILE = '.factory/pipelines.ts'

function write(root: string, files: Record<string, string>) {
  for (const [path, content] of Object.entries(files)) {
    mkdirSync(dirname(join(root, path)), { recursive: true })
    writeFileSync(join(root, path), content)
  }
}

function project() {
  const root = mkdtempSync(join(tmpdir(), 'factory-hook-'))
  write(root, { [CONFIG_FILE]: CONFIG, [PIPELINES_FILE]: PIPELINES })
  return { root }
}

const payload = (file: string, cwd?: string) => JSON.stringify({ cwd, tool_input: { file_path: file } })

/** Whether the hook synced, given the file an edit names. */
async function syncs(file: (root: string) => string, cwd = project()) {
  const report = await syncOnEdit({ cwd: cwd.root, payload: payload(file(cwd.root)) })
  return report !== undefined
}

describe('syncOnEdit', () => {
  it.each([
    ['the config', CONFIG_FILE],
    ['the pipelines', PIPELINES_FILE],
    ['a prompt', '.factory/prompts/review.ts'],
  ])('syncs an edit of %s', async (_, file) => {
    expect(await syncs((root) => join(root, file))).toBe(true)
  })

  it('renders the config as the edit left it', async () => {
    const { root } = project()
    write(root, { [CONFIG_FILE]: configOf('audit') })
    await syncOnEdit({ cwd: root, payload: payload(join(root, CONFIG_FILE)) })
    expect(readFileSync(join(root, '.claude/skills/audit/SKILL.md'), 'utf8')).toContain('Run audit.')
  })

  it.each([
    ['a file of the project', 'src/index.ts'],
    ['a generated file', '.claude/skills/review/SKILL.md'],
    ['the installed factory', '.factory/node_modules/@theodo/bernard/package.json'],
    ['the lock sync writes', '.factory/factory.lock.json'],
    ['.factory/ itself', '.factory'],
    ['a sibling whose name starts the same', '.factory-old/factory.config.ts'],
    ['a path that climbs out of .factory/', '.factory/../src/index.ts'],
  ])('syncs nothing for an edit of %s', async (_, file) => {
    expect(await syncs((root) => join(root, file))).toBe(false)
  })

  it("syncs nothing for an edit of another project's overlay", async () => {
    const other = project()
    expect(await syncs(() => join(other.root, CONFIG_FILE))).toBe(false)
  })

  it.each([
    ['', 'an empty payload'],
    ['not json', 'text that is not JSON'],
    ['{"tool_input":{"command":"ls .factory"}}', 'a payload that names no file'],
  ])('syncs nothing for %j: %s', async (text) => {
    const { root } = project()
    expect(await syncOnEdit({ cwd: root, payload: text })).toBeUndefined()
  })

  it("resolves a relative path against the session's directory", async () => {
    const { root } = project()
    const edit = payload('factory.config.ts', join(root, '.factory'))
    expect(await syncOnEdit({ cwd: root, payload: edit })).toBeDefined()
    const outside = payload('factory.config.ts', join(root, 'src'))
    expect(await syncOnEdit({ cwd: root, payload: outside })).toBeUndefined()
  })

  it('syncs an edit made through a symlink to the project root, or from a project root that is one', async () => {
    const cwd = project()
    const link = join(mkdtempSync(join(tmpdir(), 'factory-link-')), 'project')
    symlinkSync(cwd.root, link)
    expect(await syncs(() => join(link, CONFIG_FILE), cwd)).toBe(true)
    expect(await syncs(() => join(cwd.root, CONFIG_FILE), { ...cwd, root: link })).toBe(true)
  })

  it('syncs an edit of an overlay file that links outside, and of the overlay through a folder link', async () => {
    const cwd = project()
    const shared = mkdtempSync(join(tmpdir(), 'factory-shared-'))
    writeFileSync(join(shared, 'extra.ts'), PROMPT)
    mkdirSync(join(cwd.root, '.factory/prompts'), { recursive: true })
    symlinkSync(join(shared, 'extra.ts'), join(cwd.root, '.factory/prompts/extra.ts'))
    expect(await syncs((root) => join(root, '.factory/prompts/extra.ts'), cwd)).toBe(true)
    symlinkSync(join(cwd.root, '.factory/prompts'), join(cwd.root, 'prompts-link'))
    expect(await syncs((root) => join(root, 'prompts-link/extra.ts'), cwd)).toBe(true)
  })
})
