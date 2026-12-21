import { mkdirSync, mkdtempSync, readFileSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { syncOnEdit } from './hook.ts'

const skill = (name: string, frontmatter = '') =>
  `---\nname: ${name}\ndescription: Does ${name}.\n${frontmatter}---\n\nRun ${name} for {{project.name}}.\n`

const CONFIG = `export default { harness: 'claude-code', project: { name: 'Acme' }, adapters: { forge: { type: 'github' } } }\n`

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
  const coreDir = mkdtempSync(join(tmpdir(), 'factory-core-'))
  const root = mkdtempSync(join(tmpdir(), 'factory-hook-'))
  write(coreDir, {
    'skills/review/SKILL.md': skill('review', 'disable-model-invocation: true\n'),
    'skills/optimise/SKILL.md': skill('optimise', 'disable-model-invocation: true\n'),
    'skills/app-hygiene/SKILL.md': skill('app-hygiene', 'disable-model-invocation: true\n'),
    'skills/test-hygiene/SKILL.md': skill('test-hygiene', 'disable-model-invocation: true\n'),
    'skills/maintenance-tickets/SKILL.md': skill('maintenance-tickets', 'disable-model-invocation: true\n'),
    'skills/upgrade-dependencies/SKILL.md': skill('upgrade-dependencies', 'disable-model-invocation: true\n'),
    'skills/address-comments/SKILL.md': skill('address-comments', 'disable-model-invocation: true\n'),
    'skills/improve-app/SKILL.md': skill('improve-app', 'disable-model-invocation: true\n'),
    'skills/improve-tests/SKILL.md': skill('improve-tests', 'disable-model-invocation: true\n'),
    'skills/implement/SKILL.md': skill('implement', 'disable-model-invocation: true\n'),
    'skills/code-review/SKILL.md': skill('code-review', 'disable-model-invocation: true\n'),
    'skills/apply-review/SKILL.md': skill('apply-review', 'disable-model-invocation: true\n'),
    'skills/prepare/SKILL.md': skill('prepare', 'disable-model-invocation: true\n'),
    'skills/ci-fix/SKILL.md': skill('ci-fix', 'disable-model-invocation: true\n'),
    'skills/report/SKILL.md': skill('report', 'disable-model-invocation: true\n'),
    'skills/research/SKILL.md': skill('research'),
    'skills/spec/SKILL.md': skill('spec'),
    'skills/tickets/SKILL.md': skill('tickets'),
  })
  write(root, { [CONFIG_FILE]: CONFIG, [PIPELINES_FILE]: PIPELINES })
  return { coreDir, root }
}

const payload = (file: string, cwd?: string) => JSON.stringify({ cwd, tool_input: { file_path: file } })

/** Whether the hook synced, given the file an edit names. */
async function syncs(file: (root: string) => string, cwd = project()) {
  const report = await syncOnEdit({ cwd: cwd.root, payload: payload(file(cwd.root)), coreDir: cwd.coreDir })
  return report !== undefined
}

describe('syncOnEdit', () => {
  it.each([
    ['the config', CONFIG_FILE],
    ['the pipelines', PIPELINES_FILE],
    ['a slot', '.factory/slots/checks.command.md'],
    ['a new skill', '.factory/skills/new/SKILL.md'],
  ])('syncs an edit of %s', async (_, file) => {
    expect(await syncs((root) => join(root, file))).toBe(true)
  })

  it('renders the pipelines as the edit left them', async () => {
    const { coreDir, root } = project()
    write(root, { [PIPELINES_FILE]: PIPELINES.replaceAll('review', 'audit') })
    write(coreDir, { 'skills/audit/SKILL.md': skill('audit', 'disable-model-invocation: true\n') })
    await syncOnEdit({ cwd: root, payload: payload(join(root, PIPELINES_FILE)), coreDir })
    expect(readFileSync(join(root, '.claude/skills/audit/SKILL.md'), 'utf8')).toContain('Run audit for Acme.')
  })

  it('renders the overlay as the edit left it', async () => {
    const { coreDir, root } = project()
    write(root, { '.factory/skills/extra/SKILL.md': skill('extra') })
    await syncOnEdit({ cwd: root, payload: payload(join(root, '.factory/skills/extra/SKILL.md')), coreDir })
    expect(readFileSync(join(root, '.claude/skills/extra/SKILL.md'), 'utf8')).toContain('Run extra for Acme.')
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
    const { coreDir, root } = project()
    expect(await syncOnEdit({ cwd: root, payload: text, coreDir })).toBeUndefined()
  })

  it("resolves a relative path against the session's directory", async () => {
    const { coreDir, root } = project()
    const edit = payload('factory.config.ts', join(root, '.factory'))
    expect(await syncOnEdit({ cwd: root, payload: edit, coreDir })).toBeDefined()
    const outside = payload('factory.config.ts', join(root, 'src'))
    expect(await syncOnEdit({ cwd: root, payload: outside, coreDir })).toBeUndefined()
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
    writeFileSync(join(shared, 'SKILL.md'), skill('extra'))
    mkdirSync(join(cwd.root, '.factory/skills/extra'), { recursive: true })
    symlinkSync(join(shared, 'SKILL.md'), join(cwd.root, '.factory/skills/extra/SKILL.md'))
    expect(await syncs((root) => join(root, '.factory/skills/extra/SKILL.md'), cwd)).toBe(true)
    symlinkSync(join(cwd.root, '.factory/skills/extra'), join(cwd.root, 'extra-link'))
    expect(await syncs((root) => join(root, 'extra-link/SKILL.md'), cwd)).toBe(true)
  })
})
