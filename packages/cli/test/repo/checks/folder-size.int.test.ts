import { execFileSync, spawnSync } from 'node:child_process'
import { mkdirSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { tempFolder } from '@bernard/testing/temp-folder'
import { describe, expect, it, onTestFinished } from 'vitest'

const CHECK = join(import.meta.dirname, '../../../../../scripts/checks/layout/folder-size.ts')

const names = (count: number) => Array.from({ length: count }, (_, index) => `src/file${index}.ts`)

const repoWith = (files: string[]) => {
  const dir = tempFolder('folder-size-')
  onTestFinished(() => rmSync(dir, { recursive: true, force: true, maxRetries: 3 }))
  const git = (...args: string[]) =>
    execFileSync('git', ['-c', 'user.name=Test', '-c', 'user.email=test@example.com', ...args], { cwd: dir })
  const add = (file: string) => {
    mkdirSync(dirname(join(dir, file)), { recursive: true })
    writeFileSync(join(dir, file), `export const path = '${file}'\n`)
  }
  git('init', '-q')
  files.forEach(add)
  git('add', '.')
  git('commit', '-q', '-m', 'chore: start')
  return {
    add,
    move: (from: string, to: string) => {
      renameSync(join(dir, from), join(dir, to))
      git('add', '-A')
    },
    check: () => spawnSync('node', [CHECK, 'HEAD'], { cwd: dir, encoding: 'utf8' }),
  }
}

describe('the folder size check', () => {
  it('accepts the file that fills a folder up to 12', () => {
    const repo = repoWith(names(11))
    repo.add('src/new.ts')

    expect(repo.check()).toMatchObject({
      status: 0,
      stdout: '✓ the 1 folders that got a new file have at most 12 files\n',
    })
  })

  it('refuses a new file in a full folder', () => {
    const repo = repoWith(names(12))
    repo.add('src/new.ts')

    const { status, stderr } = repo.check()

    expect(status).toBe(1)
    expect(stderr).toContain('✗ src/: 13 files\n')
  })

  it('refuses a file moved into a full folder', () => {
    const repo = repoWith([...names(12), 'lib/moved.ts'])
    repo.move('lib/moved.ts', 'src/moved.ts')

    expect(repo.check().status).toBe(1)
  })

  it('leaves a folder already too big alone while no file enters it', () => {
    const repo = repoWith(names(20))
    repo.move('src/file0.ts', 'src/renamed.ts')

    expect(repo.check().status).toBe(0)
  })

  it('does not count a unit test beside its source', () => {
    const repo = repoWith(names(12))
    repo.add('src/file0.test.ts')

    expect(repo.check().status).toBe(0)
  })
})
