import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { tempFolder } from '@bernard/testing/temp-folder'
import { heard } from '@bernard/testing/waits'
import { OUTLIVES_THE_TEST } from '#cli-test/helpers/machine/processes.ts'
import { tmuxDir } from '#cli-test/helpers/machine/test-env.ts'
import { bin } from '#cli-test/helpers/projects/bin-fixtures.ts'
import { changesIn } from './changes.ts'

const quoted = (word: string) => `'${word.replaceAll("'", `'\\''`)}'`

export interface Terminal {
  screen: () => string
  until: (text: string) => Promise<void>
  type: (line: string) => void
  exited: () => Promise<number>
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
    `${command}; echo $? > ${quoted(exit)}; ${OUTLIVES_THE_TEST}`,
  )
  const screen = () => tmux('capture-pane', '-p', '-J', '-S', '-', '-t', 'bernard').trimEnd()
  tmux('pipe-pane', '-t', 'bernard', `cat > ${quoted(join(dir, 'printed'))}`)
  const reached = (done: () => boolean, what: string) =>
    heard(done, {
      what: () => `bernard ${args.join(' ')} to reach ${what}:\n${screen()}`,
      subscribe: changesIn(dir),
    })
  const code = () => (existsSync(exit) ? readFileSync(exit, 'utf8').trim() : '')
  return {
    screen,
    until: (text) =>
      reached(() => {
        const ended = code() !== ''
        const shown = screen().includes(text)
        if (!shown && ended) {
          throw new Error(`bernard ${args.join(' ')} ended before ${text}:\n${screen()}`)
        }
        return shown
      }, text),
    type: (line) => {
      tmux('send-keys', '-t', 'bernard', '-l', line)
      tmux('send-keys', '-t', 'bernard', 'Enter')
    },
    exited: async () => {
      await reached(() => code() !== '', 'its end')
      return Number(code())
    },
    close: () => {
      try {
        tmux('kill-server')
      } catch {}
      rmSync(dir, { recursive: true, force: true })
    },
  }
}
