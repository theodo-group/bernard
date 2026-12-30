import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { tempFolder } from '@bernard/testing/temp-folder'
import { heard } from '@bernard/testing/waits'
import { quote } from '#cli/runners/shell.ts'
import { Tmux } from '#cli-test/helpers/machine/tmux.ts'
import { bin } from '#cli-test/helpers/projects/bin-fixtures.ts'
import { changesIn } from './changes.ts'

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
  const tmux = new Tmux(dir, env)
  const command = [process.execPath, bin, ...args, '--cwd', cwd].map(quote).join(' ')
  tmux.exec(
    'new-session',
    '-d',
    '-s',
    'bernard',
    '-x',
    '200',
    '-y',
    '50',
    `${command}; echo $? > ${quote(exit)}; sleep 3600`,
  )
  const screen = () => tmux.capturePane()
  tmux.exec('pipe-pane', '-t', 'bernard', `cat > ${quote(join(dir, 'printed'))}`)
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
      tmux.exec('send-keys', '-t', 'bernard', '-l', line)
      tmux.exec('send-keys', '-t', 'bernard', 'Enter')
    },
    exited: async () => {
      await reached(() => code() !== '', 'its end')
      return Number(code())
    },
    close: () => tmux.close(),
  }
}
