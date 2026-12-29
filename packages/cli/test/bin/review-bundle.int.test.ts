import { execFileSync, spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { tempFolder } from '@bernard/testing/temp-folder'
import { describe, expect, it } from 'vitest'
import { bin } from '#cli-test/helpers/projects/bin-fixtures.ts'

function repoWithAChange(): string {
  const repo = tempFolder('factory-review-bundle-')
  const git = (...args: string[]) => execFileSync('git', ['-C', repo, ...args])
  git('init', '-q')
  writeFileSync(join(repo, 'app.ts'), 'export const a = 1\n')
  git('add', '.')
  git('-c', 'user.name=Test', '-c', 'user.email=test@example.com', 'commit', '-qm', 'start')
  writeFileSync(join(repo, 'app.ts'), 'export const a = 2\n')
  return repo
}

describe('bernard review-bundle', () => {
  it('builds the bundle in a working copy that has no .factory/node_modules, as a step worktree has none', () => {
    const repo = repoWithAChange()

    const { status, stdout } = spawnSync(process.execPath, [bin, 'review-bundle', '--scope', 'HEAD'], {
      cwd: repo,
      encoding: 'utf8',
    })

    expect(existsSync(join(repo, '.factory/node_modules'))).toBe(false)
    expect(status).toBe(0)
    expect(stdout).toContain('- Scope: HEAD')
    expect(stdout).toContain('> 1 | export const a = 2')
  })

  it("exits with the script's code when it refuses its arguments, and writes no bundle", () => {
    const repo = repoWithAChange()
    const out = join(repo, 'tmp/review.bundle.md')

    const { status, stderr } = spawnSync(
      process.execPath,
      [bin, 'review-bundle', '--repo', repo, '--out', out, '--bogus', 'value'],
      { encoding: 'utf8' },
    )

    expect(status).toBe(1)
    expect(stderr).toContain('unknown option: --bogus')
    expect(existsSync(out)).toBe(false)
  })

  it('prints its guide for --help instead of running the script', () => {
    const { status, stdout } = spawnSync(process.execPath, [bin, 'review-bundle', '--help'], { encoding: 'utf8' })

    expect(status).toBe(0)
    expect(stdout).toContain('bernard review-bundle [--scope <scope>]')
  })
})

type Repo = { dir: string; git: (...args: string[]) => void }

function aRepo(files: Record<string, string | Buffer>): Repo {
  const dir = tempFolder('factory-review-bundle-')
  const git = (...args: string[]) => {
    execFileSync('git', ['-C', dir, ...args])
  }
  git('init', '-q')
  write(dir, files)
  git('add', '-A')
  git('-c', 'user.name=Test', '-c', 'user.email=test@example.com', 'commit', '-qm', 'start')
  git('tag', 'start')
  return { dir, git }
}

function write(dir: string, files: Record<string, string | Buffer>) {
  for (const [path, content] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, path)), { recursive: true })
    writeFileSync(join(dir, path), content)
  }
}

const SCOPES = [
  { on: 'the working tree', scope: 'working-tree', settle: (_repo: Repo) => {} },
  {
    on: 'a range',
    scope: 'start..HEAD',
    settle: ({ git }: Repo) => {
      git('add', '-A')
      git('-c', 'user.name=Test', '-c', 'user.email=test@example.com', 'commit', '-qm', 'change')
    },
  },
]

function reviewBundle(repo: Repo, args: string[]) {
  const { status, stdout, stderr } = spawnSync(process.execPath, [bin, 'review-bundle', '--repo', repo.dir, ...args], {
    encoding: 'utf8',
  })
  expect(status).toBe(0)
  return { bundle: stdout, stderr }
}

const listed = (bundle: string) =>
  bundle
    .split('\n')
    .filter((line) => /^\d+\. /.test(line))
    .map((line) => line.replace(/^\d+\. /, ''))

function section(bundle: string, shown: string): string[] {
  const lines = bundle.split('\n')
  const start = lines.findIndex((line) => line.startsWith('===== ') && line.includes(` · ${shown} · `))
  expect(start).toBeGreaterThan(-1)
  const end = lines.findIndex((line, i) => i > start && line.startsWith('===== '))
  return lines.slice(start, end === -1 ? undefined : end)
}

function theReproduction(): Repo {
  const repo = aRepo({
    'quo"te.ts': 'quote before\n',
    'tab\tname.ts': 'tab before\n',
    'café.ts': 'accent before\n',
    'src/[a].ts': 'alpha\nbeta\n',
    'src/a.ts': 'one\n',
  })
  write(repo.dir, {
    ' lead "q".ts': 'lead after\n',
    'line\nbreak.ts': 'break after\n',
    'quo"te.ts': 'quote after\n',
    'tab\tname.ts': 'tab after\n',
    'café.ts': 'accent after\n',
    'src/[a].ts': 'alpha\nBETA\n',
    'src/a.ts': 'uno\n',
  })
  return repo
}

describe.each(SCOPES)('the review bundle of files with unusual names, on $on', ({ scope, settle }) => {
  it("counts every file of the ticket's reproduction as reviewable", () => {
    const repo = theReproduction()
    settle(repo)

    const { bundle } = reviewBundle(repo, ['--scope', scope])

    expect(bundle).toContain('- Files: 7 (2 added, 5 modified)\n')
    expect(bundle).toContain('- Reviewable files: 7, with 8 content lines\n')
    expect(listed(bundle).filter((line) => line.includes('not included'))).toEqual([])
  })

  it('shows each name with a tab, a quote, a line break or a leading space with its own changed line', () => {
    const repo = theReproduction()
    settle(repo)

    const { bundle } = reviewBundle(repo, ['--scope', scope])

    expect(listed(bundle)).toEqual(
      expect.arrayContaining([
        'A  lead "q".ts (1 changed line(s))',
        'A line\\u000abreak.ts (1 changed line(s))',
        'M quo"te.ts (1 changed line(s))',
        'M tab\\u0009name.ts (1 changed line(s))',
        'M café.ts (1 changed line(s))',
      ]),
    )
    expect(section(bundle, ' lead "q".ts')).toContain('> 1 | lead after')
    expect(section(bundle, 'line\\u000abreak.ts')).toContain('> 1 | break after')
    expect(section(bundle, 'quo"te.ts')).toEqual(expect.arrayContaining(['> 1 | quote after', '  - | quote before']))
    expect(section(bundle, 'tab\\u0009name.ts')).toEqual(
      expect.arrayContaining(['> 1 | tab after', '  - | tab before']),
    )
    expect(section(bundle, 'café.ts')).toEqual(expect.arrayContaining(['> 1 | accent after', '  - | accent before']))
  })

  it('spells out a line break and a tab of a name in the manifest and the header, so no name forges a line', () => {
    const repo = theReproduction()
    settle(repo)

    const { bundle } = reviewBundle(repo, ['--scope', scope])

    expect(section(bundle, 'line\\u000abreak.ts')[0]).toMatch(
      /^===== \d\/7 · added · line\\u000abreak\.ts · 1 lines · /,
    )
    expect(section(bundle, 'tab\\u0009name.ts')[0]).toMatch(/^===== \d\/7 · modified · tab\\u0009name\.ts · 1 lines · /)
    expect(bundle).not.toContain('line\nbreak.ts')
    expect(bundle).not.toContain('tab\tname.ts')
    expect(bundle.split('\n').filter((line) => line.startsWith('break.ts'))).toEqual([])
  })

  it('shows only the changes of src/[a].ts beside src/a.ts, which the name would match as a pattern', () => {
    const repo = theReproduction()
    settle(repo)

    const { bundle } = reviewBundle(repo, ['--scope', scope])
    const bracketed = section(bundle, 'src/[a].ts')

    expect(listed(bundle)).toEqual(
      expect.arrayContaining(['M src/[a].ts (1 changed line(s))', 'M src/a.ts (1 changed line(s))']),
    )
    expect(bracketed[0]).toContain(' · 1 hunk(s) · 1 changed line(s) =====')
    expect(bracketed.filter((line) => line.startsWith('>'))).toEqual(['> 2 | BETA'])
    expect(bracketed).toContain('  1 line(s) removed by this change:')
    expect(bracketed.filter((line) => line.startsWith('  - | '))).toEqual(['  - | beta'])
    expect(bracketed.join('\n')).not.toContain('src/a.ts')
  })

  it('lists a renamed file under its new name, and the files after it under their own', () => {
    const repo = aRepo({ 'old name.ts': 'kept line\n', 'z.ts': 'before\n' })
    repo.git('mv', 'old name.ts', 'new\tname.ts')
    write(repo.dir, { 'z.ts': 'after\n' })
    settle(repo)

    const { bundle } = reviewBundle(repo, ['--scope', scope])

    expect(listed(bundle)).toEqual(['R new\\u0009name.ts (1 changed line(s))', 'M z.ts (1 changed line(s))'])
    expect(section(bundle, 'new\\u0009name.ts')).toContain('> 1 | kept line')
  })

  it('lists an unusual name under a --list-only prefix without its content', () => {
    const repo = aRepo({ 'docs/tab\tname.md': 'before\n', 'app.ts': 'export const a = 1\n' })
    write(repo.dir, {
      'docs/tab\tname.md': 'after\n',
      'docs/line\nbreak.md': 'new\n',
      'app.ts': 'export const a = 2\n',
    })
    settle(repo)

    const { bundle } = reviewBundle(repo, ['--scope', scope, '--list-only', 'docs/'])

    expect(listed(bundle)).toEqual(
      expect.arrayContaining([
        'A docs/line\\u000abreak.md (1 changed line(s)) · not included: listed only',
        'M docs/tab\\u0009name.md (1 changed line(s)) · not included: listed only',
        'M app.ts (1 changed line(s))',
      ]),
    )
    expect(bundle).toContain('- Reviewable files: 1, with 1 content lines\n')
  })

  it('carries an empty added file and counts it as reviewable', () => {
    const repo = aRepo({ 'app.ts': 'export const a = 1\n' })
    write(repo.dir, { 'empty.ts': '' })
    settle(repo)

    const { bundle } = reviewBundle(repo, ['--scope', scope])

    expect(listed(bundle)).toEqual(['A empty.ts (0 changed line(s))'])
    expect(bundle).toContain('- Reviewable files: 1, with 0 content lines\n')
    expect(section(bundle, 'empty.ts')[0]).toBe(
      '===== 1/1 · added · empty.ts · 0 lines · 0 hunk(s) · 0 changed line(s) =====',
    )
  })

  it('prints no error from git while it reads the files', () => {
    const repo = theReproduction()
    write(repo.dir, { 'empty.ts': '' })
    settle(repo)

    const { stderr } = reviewBundle(repo, ['--scope', scope])

    expect(stderr).toBe('')
  })

  it('still leaves out a deleted file and a binary file for their own reason', () => {
    const repo = aRepo({ 'gone.ts': '', 'logo.bin': Buffer.from([0, 1, 2]), 'app.ts': 'export const a = 1\n' })
    rmSync(join(repo.dir, 'gone.ts'))
    write(repo.dir, { 'logo.bin': Buffer.from([0, 1, 3]), 'app.ts': 'export const a = 2\n' })
    settle(repo)

    const { bundle } = reviewBundle(repo, ['--scope', scope])

    expect(listed(bundle)).toEqual(
      expect.arrayContaining([
        'D gone.ts (0 changed line(s)) · not included: deleted, no text content',
        'M logo.bin (0 changed line(s)) · not included: binary',
        'M app.ts (1 changed line(s))',
      ]),
    )
    expect(bundle).toContain('- Reviewable files: 1, with 1 content lines\n')
  })

  it.runIf(process.platform === 'linux')('still marks a name that is not valid UTF-8 as unreadable', () => {
    const repo = aRepo({ 'app.ts': 'export const a = 1\n' })
    writeFileSync(Buffer.concat([Buffer.from(`${repo.dir}/bad`), Buffer.from([0xff]), Buffer.from('.ts')]), 'text\n')
    settle(repo)

    const { bundle } = reviewBundle(repo, ['--scope', scope])

    expect(listed(bundle)).toEqual(['A bad�.ts (0 changed line(s)) · not included: unreadable'])
    expect(bundle).toContain('- Reviewable files: 0, with 0 content lines\n')
  })
})
