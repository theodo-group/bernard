import { execFileSync, spawnSync } from 'node:child_process'
import { chmodSync, cpSync, mkdirSync, readFileSync, renameSync, symlinkSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { tempFolder } from '@bernard/testing/temp-folder'
import { describe, expect, it } from 'vitest'

const REPO = join(import.meta.dirname, '../../../..')

// biome-ignore lint/style/noProcessEnv: the hooks find git, jq and node on the machine's PATH
const { PATH = '' } = process.env

function hook(name: string, { input, cwd = REPO, env = {}, args = [] }: Given) {
  const file = join(REPO, name)
  const [command, rest] = name.endsWith('.ts') ? [process.execPath, [file]] : [file, []]
  const { status, stdout, stderr } = spawnSync(command, [...rest, ...args], {
    cwd,
    input: typeof input === 'string' ? input : JSON.stringify(input),
    encoding: 'utf8',
    env: { PATH, ...env },
  })
  return { status, stdout, stderr }
}

interface Given {
  input: unknown
  cwd?: string
  env?: Record<string, string>
  args?: string[]
}

function repo(files: Record<string, string> = {}) {
  const root = tempFolder('hooks-')
  const git = (...args: string[]) =>
    execFileSync('git', ['-C', root, '-c', 'user.name=Test', '-c', 'user.email=test@example.com', ...args], {
      encoding: 'utf8',
    }).trim()
  git('init', '-q', '-b', 'main')
  const write = (path: string, text: string) => {
    mkdirSync(dirname(join(root, path)), { recursive: true })
    writeFileSync(join(root, path), text)
    return join(root, path)
  }
  for (const [path, text] of Object.entries(files)) {
    write(path, text)
  }
  return { root, git, write }
}

describe('the hook that lints an edited file', () => {
  const linted = () => {
    const project = repo()
    mkdirSync(join(project.root, 'node_modules/.bin'), { recursive: true })
    symlinkSync(join(REPO, 'node_modules/.bin/biome'), join(project.root, 'node_modules/.bin/biome'))
    cpSync(join(REPO, 'biome.json'), join(project.root, 'biome.json'))
    cpSync(join(REPO, 'scripts/biome'), join(project.root, 'scripts/biome'), { recursive: true })
    return project
  }

  it('reports to the session what Biome cannot fix', () => {
    const file = linted().write('a.ts', 'export const a = b as string\n')

    const { status, stderr } = hook('scripts/hooks/format-edited.sh', { input: { tool_input: { file_path: file } } })

    expect(status).toBe(2)
    expect(stderr).toContain('No cast but `as const`')
  })

  it('fixes what Biome can, and says nothing', () => {
    const file = linted().write('a.ts', 'export const a = "x";\n')

    const { status, stderr } = hook('scripts/hooks/format-edited.sh', { input: { tool_input: { file_path: file } } })

    expect({ status, stderr }).toEqual({ status: 0, stderr: '' })
    expect(readFileSync(file, 'utf8')).toBe("export const a = 'x'\n")
  })
})

describe('the hook that advises on an edit', () => {
  const adviceOn = (edit: { file: string; before: string; after: string }) => {
    const input = { file_path: join(REPO, edit.file), old_string: edit.before, new_string: edit.after }
    const { status, stdout } = hook('scripts/hooks/advise-edit.ts', { input: { tool_input: input } })
    expect(status).toBe(0)
    return stdout === '' ? '' : JSON.parse(stdout).hookSpecificOutput.additionalContext
  }

  it('names a comment the edit removed, not one it kept', () => {
    const advice = adviceOn({
      file: 'packages/cli/src/processes/lock.ts',
      before: '// Warning: kept\n// Warning: lost\nconst a = 1',
      after: '  // Warning: kept\n  const a = 2',
    })

    expect(advice).toContain('// Warning: lost')
    expect(advice).not.toContain('// Warning: kept')
  })

  it('questions an ignore of a rule this repo rarely ignores, not the usual ones', () => {
    const file = 'packages/cli/src/processes/lock.ts'
    const ignore = (rule: string) => ({ file, before: '', after: `// biome-ignore lint/${rule}: a need` })

    expect(adviceOn(ignore('complexity/noExcessiveCognitiveComplexity'))).toContain('noExcessiveCognitiveComplexity')
    expect(adviceOn(ignore('style/noProcessEnv'))).toBe('')
  })

  it('names the term to use for a word the glossary avoids, but not for one in code', () => {
    const file = 'docs/overlay.md'

    expect(adviceOn({ file, before: '', after: 'The workflow starts.' })).toContain('"workflow": _Pipeline_')
    expect(adviceOn({ file, before: '', after: 'Edit `.github/workflow/`.' })).toBe('')
  })

  it.each([
    ['outside any git repository', () => tempFolder('hooks-')],
    ['in another repository', () => repo().root],
  ])('says nothing on a file %s', (_, folder) => {
    const input = { file_path: join(folder(), 'a.md'), content: 'The workflow starts.' }

    expect(hook('scripts/hooks/advise-edit.ts', { input: { tool_input: input } })).toEqual({
      status: 0,
      stdout: '',
      stderr: '',
    })
  })
})

describe('the hook on the integration suite', () => {
  const statusOf = (command: string) =>
    hook('scripts/hooks/guard-test-int.sh', { input: { tool_input: { command } } }).status

  it.each([
    'pnpm test:int',
    'pnpm test:int 2>&1 | tail -5',
    "pnpm test:int -t 'blocks a | b'",
    'pnpm test:int --reporter=json > out.txt',
    'cd packages && CI=1 pnpm test:int',
  ])('refuses `%s`, which names no file', (command) => {
    expect(statusOf(command)).toBe(2)
  })

  it.each([
    'pnpm test:int packages/viewer/',
    "pnpm test:int -t 'a|b' packages/cli/test/answers/block.int.test.ts",
    'pnpm test:int:all',
    'pnpm test',
    'pnpm test:int --silent "packages/viewer/"',
    'grep "pnpm test:int" CONTRIBUTING.md',
    'git commit -m "docs: drop pnpm test:int; CI runs it"',
    "cat > notes <<'EOT'\npnpm test:int\nEOT",
  ])('lets `%s` through', (command) => {
    expect(statusOf(command)).toBe(0)
  })
})

describe('the hook that checks before a session stops', () => {
  const checked = (red: string) => {
    const project = repo({
      'scripts/hooks/check-before-stop.sh': '',
      'node_modules/.bin/biome': '',
      '.gitignore': 'node_modules\nbin\n',
    })
    chmodSync(join(project.root, 'node_modules/.bin/biome'), 0o755)
    chmodSync(project.write('bin/pnpm', `#!/bin/sh\necho "$1 ran"\n[ "$1" != "${red}" ]\n`), 0o755)
    project.git('add', '.')
    project.git('commit', '-qm', 'chore: start')
    const env = { PATH: `${join(project.root, 'bin')}:${PATH}` }
    return { ...project, stop: () => hook('scripts/hooks/check-before-stop.sh', { input: { cwd: project.root }, env }) }
  }

  it('hands the session the output of a red check, once per state of the working tree', () => {
    const { write, stop } = checked('typecheck')
    write('a.ts', 'one')

    const first = stop()
    const unchanged = stop()
    write('a.ts', 'two')
    const changed = stop()

    expect(first.status).toBe(2)
    expect(first.stderr).toContain('`pnpm typecheck` fails:\ntypecheck ran')
    expect(first.stderr).not.toContain('`pnpm lint` fails')
    expect(unchanged.status).toBe(0)
    expect(changed.status).toBe(2)
  })

  it('checks what the session committed, and not again what it checked before the commit', () => {
    const { git, write, stop } = checked('lint')
    write('a.ts', 'one')
    git('add', '.')
    git('commit', '-qm', 'feat: a')

    expect(stop().status).toBe(2)

    write('a.ts', 'two')
    expect(stop().status).toBe(2)
    git('commit', '-qam', 'feat: b')
    expect(stop().status).toBe(0)
  })

  it('checks again what an interrupted check left unchecked', () => {
    const { root, write, stop } = checked('lint')
    write('a.ts', 'one')
    const pnpm = join(root, 'bin/pnpm')
    renameSync(pnpm, `${pnpm}-red`)
    chmodSync(write('bin/pnpm', '#!/bin/sh\nkill -9 "$PPID"\nsleep 1\n'), 0o755)
    stop()
    // Warning: a check outlives the killed hook, and Linux refuses to write a file that is being executed (ETXTBSY): it is replaced, not written.
    renameSync(`${pnpm}-red`, pnpm)

    expect(stop().status).toBe(2)
  })

  it('lets a session stop when the checks are green, or nothing changed', () => {
    const { write, stop } = checked('none')
    expect(stop().status).toBe(0)
    write('a.ts', 'one')
    expect(stop().status).toBe(0)
  })
})

describe('the hooks of a session in a worktree', () => {
  const { hooks } = JSON.parse(readFileSync(join(REPO, '.claude/settings.json'), 'utf8'))
  const commandOf = (event: string, script: string): string =>
    hooks[event]
      .flatMap((group: { hooks: { command: string }[] }) => group.hooks.map(({ command }) => command))
      .find((command: string) => command.includes(`/scripts/hooks/${script}`))
  const run = (command: string, cwd: string) =>
    spawnSync('sh', ['-c', command], {
      cwd,
      input: JSON.stringify({ cwd, tool_input: { command: 'pnpm test:int' } }),
      encoding: 'utf8',
      env: { PATH, CLAUDE_PROJECT_DIR: '/another/checkout' },
    })

  it('run the scripts of that worktree, not of the main checkout', () => {
    const { status, stderr } = run(commandOf('PreToolUse', 'guard-test-int.sh'), join(REPO, 'packages'))

    expect(status).toBe(2)
    expect(stderr).toContain('Blocked: `pnpm test:int`')
  })

  it.each([
    ['PreToolUse', 'guard-test-int.sh'],
    ['PostToolUse', 'format-edited.sh'],
    ['PostToolUse', 'advise-edit.ts'],
    ['Stop', 'check-before-stop.sh'],
  ])('on %s, say nothing where %s does not exist', (event, script) => {
    const { status, stderr } = run(commandOf(event, script), repo().root)

    expect({ status, stderr }).toEqual({ status: 0, stderr: '' })
  })
})

describe('the hook on a commit message', () => {
  const statusOf = (message: string) => {
    const file = repo().write('message', message)
    return hook('.githooks/commit-msg', { input: '', args: [file] }).status
  }

  it.each(['fix the lock', 'Feat: x', 'feat(viewer) x', 'feat:x'])('refuses the title `%s`', (title) => {
    expect(statusOf(`${title}\n`)).toBe(1)
  })

  it.each([
    'feat(viewer): name the column',
    'chore!: drop it',
    'fix: x\n\nWhy.\n\nCo-Authored-By: A <a@example.com>',
    "Merge branch 'main'",
    'Revert "feat: x"',
  ])('takes the message `%s`', (message) => {
    expect(statusOf(`${message}\n`)).toBe(0)
  })
})

describe('the hook on a push', () => {
  it('refuses an agent’s push to main, and lets a human’s through', () => {
    const push = (env: Record<string, string>) =>
      hook('.githooks/pre-push', { input: 'refs/heads/x 1 refs/heads/main 0\n', env }).status

    expect(push({ CLAUDECODE: '1' })).toBe(1)
    expect(push({})).toBe(0)
  })
})
