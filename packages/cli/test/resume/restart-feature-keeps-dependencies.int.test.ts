import { appendFileSync, existsSync, mkdirSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { id } from '@bernard/testing/ids'
import { describe, expect, it } from 'vitest'
import { git } from '#cli-test/helpers/machine/git.ts'
import { featureStep, localRunner, project, worktree } from '#cli-test/helpers/projects/local-project.ts'

const write = (path: string) => {
  mkdirSync(dirname(path), { recursive: true })
  writeFileSync(path, 'x\n')
}

describe.concurrent('a fresh run of a feature', { timeout: 60_000 }, () => {
  it('restart: removes the ignored .pipeline folders and keeps the ignored dependencies', async () => {
    const root = project()
    const runner = await localRunner(root).ready
    await runner.run(featureStep())
    const copy = worktree(root)
    appendFileSync(join(root, '.git/info/exclude'), 'node_modules/\n')
    for (const path of [
      'node_modules/pkg/index.js',
      '.factory/node_modules/.bin/bernard',
      '.pipeline/x',
      'docs/f/.pipeline/y',
    ]) {
      write(join(copy, path))
    }
    expect(git(copy, 'check-ignore', '-v', '.pipeline/x', 'docs/f/.pipeline/y')).toMatch(
      /info\/exclude:\d+:\*\*\/\.pipeline\//,
    )

    await runner.restartFeature(id.FEATURE, id.MAIN_BRANCH)

    expect(existsSync(join(copy, '.pipeline'))).toBe(false)
    expect(existsSync(join(copy, 'docs/f/.pipeline'))).toBe(false)
    expect(existsSync(join(copy, 'node_modules/pkg/index.js'))).toBe(true)
    expect(existsSync(join(copy, '.factory/node_modules/.bin/bernard'))).toBe(true)
  })

  it('restart: still removes the untracked files git does not ignore', async () => {
    const root = project()
    const runner = await localRunner(root).ready
    await runner.run(featureStep())
    const copy = worktree(root)
    write(join(copy, 'src/draft.ts'))

    await runner.restartFeature(id.FEATURE, id.MAIN_BRANCH)

    expect(existsSync(join(copy, 'src'))).toBe(false)
  })
})
