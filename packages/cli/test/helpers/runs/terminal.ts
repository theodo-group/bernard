import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { tempFolder } from '@bernard/testing/temp-folder'
import { quote } from '#cli/runners/shell.ts'
import { Tmux } from '#cli-test/helpers/machine/tmux.ts'
import { bin } from '#cli-test/helpers/projects/bin-fixtures.ts'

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
    `${command}; echo $? > ${quote(exit)}; sleep 600`,
  )
  const screen = () => tmux.capturePane()
  const exitCode = () => {
    const written = existsSync(exit) ? readFileSync(exit, 'utf8').trim() : ''
    return written === '' ? undefined : Number(written)
  }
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
      tmux.exec('send-keys', '-t', 'bernard', '-l', line)
      tmux.exec('send-keys', '-t', 'bernard', 'Enter')
    },
    exited: ({ timeout = 120_000 } = {}) => poll(exitCode, { what: 'its end', timeout }),
    close: () => tmux.close(),
  }
}
