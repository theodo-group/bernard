import { execFileSync, spawnSync } from 'node:child_process'
import { chmodSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { tempFolder } from '@bernard/testing/temp-folder'
import { describe, expect, it, onTestFinished } from 'vitest'

const SCRIPT = join(import.meta.dirname, '../../../../../scripts/comments-only.ts')

const repoWith = (files: Record<string, string>) => {
  const root = tempFolder('comments-only-')
  onTestFinished(() => rmSync(root, { recursive: true, force: true }))
  const git = (...args: string[]) =>
    execFileSync('git', ['-c', 'user.name=Test', '-c', 'user.email=test@example.com', ...args], { cwd: root })
  const commit = (changes: Record<string, string>) => {
    for (const [file, text] of Object.entries(changes)) {
      mkdirSync(dirname(join(root, file)), { recursive: true })
      writeFileSync(join(root, file), text)
    }
    git('add', '.')
    git('commit', '-q', '-m', 'test: change')
  }
  git('init', '-q')
  commit(files)
  return { root, commit, check: () => spawnSync('node', [SCRIPT, 'HEAD^1'], { cwd: root, encoding: 'utf8' }) }
}

const checkEdit = ({ file, before, after }: { file: string; before: string; after: string }) => {
  const repo = repoWith({ [file]: before })
  repo.commit({ [file]: after })
  return repo.check()
}

describe('the comments-only script', () => {
  it.each([
    { edit: 'a line comment', file: 'src/a.ts', before: '// one\nlet a = 1n\n', after: 'let a = 1n // two\n' },
    { edit: 'a JSDoc', file: 'src/a.ts', before: 'type A = 1\n', after: '/** An A. */\ntype A = 1\n' },
    { edit: 'a comment of a component', file: 'src/a.tsx', before: 'f(<p>a</p>)\n', after: '// one\nf(<p>a</p>)\n' },
    { edit: 'a page of the docs', file: 'docs/a.md', before: 'one\n', after: 'two\n' },
    { edit: 'the NOTICE', file: 'NOTICE', before: 'one\n', after: 'two\n' },
  ])('finds no code in an edit of $edit', (edit) => {
    expect(checkEdit(edit).status).toBe(0)
  })

  it.each([
    { edit: 'a value', file: 'src/a.ts', before: 'let a = 1\n', after: 'let a = 2\n' },
    { edit: 'a string that reads as a comment', file: 'src/a.ts', before: "f('// a')\n", after: "f('// b')\n" },
    { edit: 'a statement put in a comment', file: 'src/a.ts', before: 'f()\n', after: '// f()\n' },
    { edit: 'a comment a tool reads', file: 'src/a.ts', before: 'f()\n', after: '/* @__PURE__ */ f()\n' },
    { edit: 'a file that does not parse', file: 'src/a.ts', before: 'let = = 1\n', after: '// a\nlet = = 1\n' },
    { edit: 'a comment of a shell script', file: 'a.sh', before: '# one\n', after: '# two\n' },
    { edit: 'the Markdown of the core', file: 'core/a.md', before: 'one\n', after: 'two\n' },
    { edit: 'a comment of a fixture', file: 'fixtures/a.ts', before: '// one\n', after: '// two\n' },
  ])('finds code in an edit of $edit', (edit) => {
    expect(checkEdit(edit).status).toBe(1)
  })

  it('names the file that holds code beside one that holds a comment', () => {
    const repo = repoWith({ 'src/a.ts': 'f()\n', 'src/b.ts': 'f()\n' })
    repo.commit({ 'src/a.ts': '// one\nf()\n', 'src/b.ts': 'g()\n' })

    expect(repo.check().stdout).toBe('✗ the change holds code: src/b.ts\n')
  })

  it('finds code in a new file that holds a comment only', () => {
    const repo = repoWith({ 'src/a.ts': 'f()\n' })
    repo.commit({ 'src/b.ts': '// one\n' })

    expect(repo.check().status).toBe(1)
  })

  it('finds code in a script that becomes executable', () => {
    const repo = repoWith({ 'src/a.ts': 'f()\n' })
    chmodSync(join(repo.root, 'src/a.ts'), 0o755)
    repo.commit({})

    expect(repo.check().status).toBe(1)
  })
})
