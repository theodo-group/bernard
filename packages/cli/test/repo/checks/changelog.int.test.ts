import { spawnSync } from 'node:child_process'
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { tempFolder } from '@bernard/testing/temp-folder'
import { describe, expect, it } from 'vitest'

const SCRIPTS = join(import.meta.dirname, '../../../../../scripts')

const COMPLETE = '## 1.1.0\n\n### Upgrade\n\n1. Rename `a`.\n\n### Highlights\n\n- `b`.\n'
const OLDER = '\n## 1.0.0\n\n### Upgrade\n\nNothing to change.\n\n### Highlights\n\n- `c`.\n'

function repoWith(changelog: string) {
  const cwd = tempFolder('changelog-')
  writeFileSync(join(cwd, 'package.json'), '{ "version": "1.1.0" }\n')
  writeFileSync(join(cwd, 'CHANGELOG.md'), `# Changelog\n\n${changelog}`)
  return cwd
}

const run = (cwd: string, ...args: string[]) => spawnSync(process.execPath, args, { cwd, encoding: 'utf8' })

const check = (cwd: string) => run(cwd, join(SCRIPTS, 'checks/changelog.ts'))

describe('the changelog', () => {
  it('passes the check once both parts of the version say something', () => {
    const { status, stderr } = check(repoWith(COMPLETE + OLDER))
    expect(status, stderr).toBe(0)
  })

  it.each([
    ['has no section', OLDER, 'has no section "## 1.1.0"'],
    ['has an empty part', `## 1.1.0\n\n### Upgrade\n\n### Highlights\n\n- \`b\`.\n${OLDER}`, 'nothing under Upgrade'],
    ['lacks a part', `## 1.1.0\n\n### Upgrade\n\nNothing to change.\n${OLDER}`, 'nothing under Highlights'],
    ['has only a pre-release', COMPLETE.replace('1.1.0', '1.1.0-beta.0'), 'has no section "## 1.1.0"'],
  ])('fails the check when the version %s', (...[, changelog, reason]) => {
    const { status, stderr } = check(repoWith(changelog))
    expect(status).toBe(1)
    expect(stderr).toContain(reason)
  })

  it("prints the version's section alone, for the notes of its GitHub release", () => {
    const { stdout } = run(repoWith(COMPLETE + OLDER), join(SCRIPTS, 'changelog.ts'), '1.1.0')
    expect(stdout).toBe('### Upgrade\n\n1. Rename `a`.\n\n### Highlights\n\n- `b`.\n')
  })

  it('adds the section of a release above the older ones, once', () => {
    const cwd = repoWith(OLDER.trimStart())
    const add = `import { addSection } from ${JSON.stringify(join(SCRIPTS, 'changelog.ts'))}; addSection('1.1.0'); addSection('1.1.0')`
    const { status, stderr } = run(cwd, '--input-type=module', '-e', add)
    expect(status, stderr).toBe(0)
    expect(readFileSync(join(cwd, 'CHANGELOG.md'), 'utf8')).toBe(
      `# Changelog\n\n## 1.1.0\n\n### Upgrade\n\n### Highlights\n\n${OLDER.trimStart()}`,
    )
  })
})
