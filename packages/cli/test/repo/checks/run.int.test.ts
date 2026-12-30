import { execFileSync, spawnSync } from 'node:child_process'
import { chmodSync, cpSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { tempFolder } from '@bernard/testing/temp-folder'
import { describe, expect, it } from 'vitest'

const REPO = join(import.meta.dirname, '../../../../..')
const RUNNER = 'scripts/checks/run.sh'
const HOOK = '.githooks/pre-commit'

// biome-ignore lint/style/noProcessEnv: the script finds git and bash on the machine's PATH
const { PATH = '' } = process.env

/** A repo with the runner and its hook, where each tool a check calls is a fake: red when its command line holds `red`. */
function repoWhere({ red = 'nothing' }: { red?: string } = {}) {
  const root = tempFolder('checks-')
  const env = { PATH: `${join(root, 'node_modules/.bin')}:${PATH}`, HOME: root }
  const git = (...args: string[]) =>
    execFileSync('git', ['-c', 'user.name=Test', '-c', 'user.email=test@example.com', ...args], { cwd: root, env })
  const write = (path: string, text: string) => {
    mkdirSync(dirname(join(root, path)), { recursive: true })
    writeFileSync(join(root, path), text)
  }
  for (const file of [RUNNER, HOOK]) {
    cpSync(join(REPO, file), join(root, file))
  }
  const fakes = ['node', 'pnpm', 'knip', 'biome'].map((name) => `node_modules/.bin/${name}`)
  for (const file of [...fakes, 'scripts/lint-shell.sh']) {
    write(file, `#!/bin/sh\necho "$0 $*"\ncase "$0 $*" in *${red}*) exit 1 ;; esac\n`)
    chmodSync(join(root, file), 0o755)
  }
  write('.gitignore', 'node_modules\n')
  write('src/a.ts', 'export const a = 1\n')
  git('init', '-q', '-b', 'main')
  git('add', '.')
  git('commit', '-q', '-m', 'chore: start')
  const run = (file: string, args: string[]) => spawnSync(join(root, file), args, { cwd: root, env, encoding: 'utf8' })
  return { root, git, write, run: (...args: string[]) => run(RUNNER, args), commitHook: () => run(HOOK, []) }
}

describe('scripts/checks/run.sh', () => {
  it('prints two short lines when every check is green', () => {
    const { status, stdout, stderr } = repoWhere().run('check', '--base', 'main', 'demos')

    expect({ status, stdout: stdout.replace(/\d+s/g, 'Ns'), stderr }).toEqual({
      status: 0,
      stdout: 'check (1): demos ✓\n✓ 1 passed in Ns\n',
      stderr: '',
    })
  })

  it('ends every check, then prints the output of the red ones alone', () => {
    const { status, stdout, stderr } = repoWhere({ red: 'demos.ts' }).run('check', 'demos', 'records')

    expect(status).toBe(1)
    expect(stdout).toContain('demos ✗')
    expect(stdout).toContain('records ✓')
    expect(stderr).toContain('✗ 1 of 2 failed: demos\n--- demos\n')
    expect(stderr).not.toContain('records.ts')
  })

  it('fails when one of the commands a check runs side by side fails', () => {
    expect(repoWhere({ red: 'fixtures/pi' }).run('check', 'sync').status).toBe(1)
  })

  it('refuses a name that is no check, and a base with no shared history', () => {
    const repo = repoWhere()

    expect(repo.run('check', 'demo')).toMatchObject({ status: 2, stdout: '' })
    expect(repo.run('check', '--base', 'nowhere', 'folder-size')).toMatchObject({ status: 2, stdout: '' })
  })
})

describe('the hook on a commit', () => {
  const onBranch = (given?: { red: string }) => {
    const repo = repoWhere(given)
    repo.git('update-ref', 'refs/remotes/origin/main', 'main')
    return repo
  }

  it('leaves the site out of a commit that cannot break it', () => {
    const repo = onBranch()
    repo.write('src/a.ts', 'export const a = 2\n')
    repo.git('add', '.')

    const { status, stdout } = repo.commitHook()

    expect(status).toBe(0)
    expect(stdout).toContain('biome ✓')
    expect(stdout).toContain('docs ✓')
    expect(stdout).not.toContain('site')
  })

  it.each([
    ['writes a Markdown file', (repo: ReturnType<typeof onBranch>) => repo.write('README.md', '# A\n')],
    ['changes the site', (repo: ReturnType<typeof onBranch>) => repo.write('packages/docs/theme.ts', '')],
    ['removes a file a page may link', (repo: ReturnType<typeof onBranch>) => rmSync(join(repo.root, 'src/a.ts'))],
  ])('builds the site for a commit that %s', (_, change) => {
    const repo = onBranch()
    change(repo)
    repo.git('add', '-A')

    expect(repo.commitHook().stdout).toContain('site ✓')
  })

  it('leaves the viewer’s texts out of a commit that does not touch the viewer', () => {
    const repo = onBranch()
    repo.write('src/a.ts', 'export const a = 2\n')
    repo.git('add', '.')

    expect(repo.commitHook().stdout).not.toContain('viewer-texts')
  })

  it.each(['packages/viewer/src/a.tsx', 'scripts/checks/viewer-texts/written.ts'])(
    'checks the viewer’s texts for a commit that changes %s',
    (path) => {
      const repo = onBranch()
      repo.write(path, '')
      repo.git('add', '-A')

      expect(repo.commitHook().stdout).toContain('viewer-texts ✓')
    },
  )

  it('refuses the commit when a check is red', () => {
    const repo = onBranch({ red: 'demos.ts' })

    expect(repo.commitHook().status).toBe(1)
  })

  it('leaves a merge to CI', () => {
    const repo = onBranch({ red: 'demos.ts' })
    repo.write('.git/MERGE_HEAD', String(repo.git('rev-parse', 'main')))

    expect(repo.commitHook()).toMatchObject({ status: 0, stdout: '' })
  })
})
