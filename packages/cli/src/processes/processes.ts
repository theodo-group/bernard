import { execFileSync } from 'node:child_process'

type RunCommand = (command: string, args: string[]) => string

export interface Host {
  platform: NodeJS.Platform
  run: RunCommand
  alive: (pid: number) => boolean
  cached?: boolean
}

export class StartTimeUnreadable extends Error {
  readonly command: string

  constructor(command: string, message: string) {
    super(message)
    this.command = command
  }
}

export type CommandHost = Pick<Host, 'platform' | 'run'>

export const localHost: Host = {
  platform: process.platform,
  run: (command, args) => execFileSync(command, args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }),
  alive: (pid) => {
    try {
      process.kill(pid, 0)
      return true
    } catch (error) {
      return error instanceof Error && 'code' in error && error.code === 'EPERM'
    }
  },
}

// Warning: PowerShell is slow to start and the viewer polls the locks every 2 s: on win32 a listing may reuse a start time while its pid stays alive, but a pid can be reused between two polls, so a decision to take or stop never does.
const started = new Map<number, number>()

export function startOf(pid: number, host: Host = localHost): number | undefined {
  if (!host.alive(pid)) {
    started.delete(pid)
    return undefined
  }
  const known = started.get(pid)
  if (host.cached === true && host.platform === 'win32' && known !== undefined) {
    return known
  }
  const reader = host.platform === 'win32' ? powershell : ps
  let start: number
  try {
    start = reader.read(pid, host.run)
  } catch (error) {
    if (!host.alive(pid)) {
      return undefined
    }
    throw new StartTimeUnreadable(
      reader.command,
      `\`${reader.command}\` failed (${error instanceof Error ? error.message : String(error)}), ${reader.advice}`,
    )
  }
  if (host.platform === 'win32') {
    started.set(pid, start)
  }
  return start
}

const ps = {
  command: 'ps',
  advice: 'install it where bernard runs',
  read: (pid: number, run: RunCommand): number => {
    // Warning: read before `ps` runs: a slow answer then dates the process earlier, never later than a lock it took.
    const asked = Date.now()
    const elapsed = run('ps', ['-o', 'etime=', '-p', String(pid)]).trim()
    const [days, clock] = elapsed.includes('-') ? elapsed.split('-') : ['0', elapsed]
    const seconds = (clock ?? '').split(':').reduce((total, part) => total * 60 + Number(part), 0)
    return asked - (Number(days) * 86_400 + seconds) * 1000
  },
}

const powershell = {
  command: 'powershell',
  advice: 'check that `powershell` runs',
  read: (pid: number, run: RunCommand): number => {
    const output = run('powershell.exe', [
      '-NoProfile',
      '-NonInteractive',
      '-Command',
      `(Get-Process -Id ${pid}).StartTime.ToUniversalTime().ToString('o')`,
    ]).trim()
    const start = Date.parse(output)
    if (Number.isNaN(start)) {
      throw new Error(`it printed ${JSON.stringify(output)}, not a time`)
    }
    return start
  },
}

export type TreeKill = 'killed' | 'gone' | 'unsupported'

export function killTree(pid: number, { platform, run }: CommandHost): TreeKill {
  if (platform !== 'win32') {
    return 'unsupported'
  }
  try {
    run('taskkill', ['/PID', String(pid), '/T', '/F'])
    return 'killed'
  } catch (error) {
    if (error instanceof Error && 'status' in error && error.status === 128) {
      return 'gone'
    }
    throw error
  }
}
