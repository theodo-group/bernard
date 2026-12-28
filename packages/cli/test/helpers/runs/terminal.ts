import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { tempFolder } from '@bernard/testing/temp-folder'
import { tmuxDir } from '#cli-test/helpers/machine/test-env.ts'
import { bin } from '#cli-test/helpers/projects/bin-fixtures.ts'

const quoted = (word: string) => `'${word.replaceAll("'", `'\\''`)}'`

export interface Terminal {
  screen: () => string
  until: (text: string, { timeout }?: { timeout?: number }) => Promise<void>
  type: (line: string) => void
  exited: ({ timeout }?: { timeout?: number }) => Promise<number>
  close: () => void
}

export function atTerminal({ cwd, env }: { cwd: string; env: Record<string, string> }, args: string[]): Terminal {
  const dir = tempFolder('bernard-terminal-')
  const exit = join(dir, 'exit')
  const tmux = (...words: string[]) =>
    execFileSync(join(tmuxDir, 'tmux'), ['-S', join(dir, 'socket'), ...words], {
      encoding: 'utf8',
      env: { ...env, SHELL: '/bin/sh', TERM: 'xterm-256color' },
    })
  const command = [process.execPath, bin, ...args, '--cwd', cwd].map(quoted).join(' ')
  tmux(
    'new-session',
    '-d',
    '-s',
    'bernard',
    '-x',
    '200',
    '-y',
    '50',
    `${command}; echo $? > ${quoted(exit)}; sleep 600`,
  )
  const screen = () => tmux('capture-pane', '-p', '-J', '-S', '-', '-t', 'bernard').trimEnd()
  const poll = async <Value>(found: () => Value | undefined, { what, timeout }: { what: string; timeout: number }) => {
    const deadline = Date.now() + timeout
    for (;;) {
      const value = found()
      if (value !== undefined) {
        return value
      }
      if (Date.now() > deadline) {
        throw new Error(`bernard ${args.join(' ')} did not reach ${what} within ${timeout} ms:\n${screen()}`)
      }
      await new Promise((resolve) => setTimeout(resolve, 100))
    }
  }
  return {
    screen,
    until: async (text, { timeout = 30_000 } = {}) => {
      await poll(() => (screen().includes(text) ? true : undefined), { what: text, timeout })
    },
    type: (line) => {
      tmux('send-keys', '-t', 'bernard', '-l', line)
      tmux('send-keys', '-t', 'bernard', 'Enter')
    },
    exited: ({ timeout = 120_000 } = {}) =>
      poll(
        () =>
          existsSync(exit) && readFileSync(exit, 'utf8').trim() !== '' ? Number(readFileSync(exit, 'utf8')) : undefined,
        {
          what: 'its end',
          timeout,
        },
      ),
    close: () => {
      try {
        tmux('kill-server')
      } catch {}
      rmSync(dir, { recursive: true, force: true })
    },
  }
}
