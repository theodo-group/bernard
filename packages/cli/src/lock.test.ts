import { spawn, spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { FeatureName } from '@bernard/contracts/ids'
import { id } from '@bernard/testing/ids'
import { describe, expect, it } from 'vitest'
import {
  FeatureHeldError,
  HolderUnknownError,
  heldFeatures,
  holderOf,
  lockOf,
  stopHolder,
  takeFeature,
} from './lock.ts'
import { type Host, localHost } from './processes.ts'

const refused = ({ pid }: { pid: number }) => `held by ${pid}`

function freshLock(): string {
  return lockOf({ root: mkdtempSync(join(tmpdir(), 'lock-')), scratch: 'tmp' }, id.FEATURE)
}

const SINCE = new Date().toISOString()

function writeLock(lock: string, pid: number): void {
  mkdirSync(dirname(lock), { recursive: true })
  writeFileSync(lock, JSON.stringify({ pid, since: SINCE }))
}

const deadPid = () => spawnSync('true').pid

const exitOne = () => {
  throw Object.assign(new Error('Command failed'), { status: 1 })
}

const failingPs: Host = { ...localHost, run: exitOne }

const windows = (run: Host['run']): Host => ({ platform: 'win32', alive: () => true, run })

const pidIn = (lock: string): number | undefined =>
  existsSync(lock) ? JSON.parse(readFileSync(lock, 'utf8')).pid : undefined

describe('takeFeature', () => {
  it('takes a free feature for this process, and gives it back on release', () => {
    const lock = freshLock()
    const release = takeFeature(lock, { refused })
    expect(pidIn(lock)).toBe(process.pid)
    release()
    expect(existsSync(lock)).toBe(false)
    expect(readdirSync(dirname(lock))).toEqual([])
  })

  it('refuses a feature a live process holds, naming it, and leaves its lock as it was', () => {
    const lock = freshLock()
    writeLock(lock, process.ppid)
    expect(() => takeFeature(lock, { refused })).toThrow(new FeatureHeldError(`held by ${process.ppid}`))
    expect(JSON.parse(readFileSync(lock, 'utf8')).pid).toBe(process.ppid)
    expect(readdirSync(dirname(lock))).toEqual(['invoices.lock'])
  })

  it('takes over a feature whose holder is gone', () => {
    const lock = freshLock()
    writeLock(lock, deadPid())
    const release = takeFeature(lock, { refused })
    expect(pidIn(lock)).toBe(process.pid)
    release()
  })

  it('leaves on release a lock another process took since', () => {
    const lock = freshLock()
    const release = takeFeature(lock, { refused })
    writeLock(lock, process.ppid)
    release()
    expect(pidIn(lock)).toBe(process.ppid)
  })
})

describe('heldFeatures', () => {
  it('lists each feature a live process drives, with its process, and not one whose holder is gone', () => {
    const root = mkdtempSync(join(tmpdir(), 'lock-'))
    writeLock(lockOf({ root, scratch: 'tmp' }, id.FEATURE), process.ppid)
    writeLock(lockOf({ root, scratch: 'tmp' }, FeatureName.parse('payroll')), deadPid())

    expect(heldFeatures(root, 'tmp')).toEqual([{ feature: id.FEATURE, driver: { pid: process.ppid, since: SINCE } }])
  })

  it('lists no feature whose lock names a pid a process started after the lock was taken', () => {
    const root = mkdtempSync(join(tmpdir(), 'lock-'))
    const lock = lockOf({ root, scratch: 'tmp' }, id.FEATURE)
    mkdirSync(dirname(lock), { recursive: true })
    writeFileSync(lock, JSON.stringify({ pid: process.pid, since: '2026-01-01T00:00:00.000Z' }))

    expect(heldFeatures(root, 'tmp')).toEqual([])
  })

  it('lists no feature in a project that never took a lock', () => {
    expect(heldFeatures(mkdtempSync(join(tmpdir(), 'lock-')), 'tmp')).toEqual([])
  })
})

describe('a lock whose holder is alive but whose start time cannot be read', () => {
  it('cannot tell whether its holder drives the feature, naming `ps`', () => {
    const lock = freshLock()
    writeLock(lock, process.ppid)

    expect(() => holderOf(lock, failingPs)).toThrow(
      new HolderUnknownError(
        `cannot tell whether process ${process.ppid} still drives its feature: \`ps\` failed (Command failed), install it where bernard runs`,
      ),
    )
  })

  it('is refused to a run, and left in place', () => {
    const lock = freshLock()
    writeLock(lock, process.ppid)

    expect(() => takeFeature(lock, { refused, host: failingPs })).toThrow(HolderUnknownError)
    expect(JSON.parse(readFileSync(lock, 'utf8'))).toEqual({ pid: process.ppid, since: SINCE })
    expect(readdirSync(dirname(lock))).toEqual(['invoices.lock'])
  })
})

describe('a lock whose holder ends between the liveness check and the read of its start time', () => {
  const endingHolder = (): Host => {
    const living = [true, false]
    return { ...localHost, alive: () => living.shift() ?? false, run: exitOne }
  }

  it('has no holder', () => {
    const lock = freshLock()
    writeLock(lock, process.ppid)

    expect(holderOf(lock, endingHolder())).toBeUndefined()
  })

  it('is taken over by a run', () => {
    const lock = freshLock()
    writeLock(lock, process.ppid)
    const release = takeFeature(lock, { refused, host: endingHolder() })
    expect(pidIn(lock)).toBe(process.pid)
    release()
  })
})

describe('a lock whose liveness check fails for another reason than a missing process', () => {
  it('surfaces that error, not an unknown holder', () => {
    const lock = freshLock()
    writeLock(lock, process.ppid)
    const broken: Host = {
      ...localHost,
      alive: () => {
        throw new Error('EIO')
      },
    }

    const read = () => holderOf(lock, broken)

    expect(read).toThrow(new Error('EIO'))
    expect(read).not.toThrow(HolderUnknownError)
  })
})

describe('a lock on Windows', () => {
  it('is held by a live process that PowerShell says started before the lock was taken', () => {
    const lock = freshLock()
    writeLock(lock, 7001)

    expect(
      holderOf(
        lock,
        windows(() => '2026-01-01T00:00:00.0000000Z'),
      ),
    ).toEqual({ pid: 7001, since: SINCE })
  })

  it('is not held by a live process that PowerShell says started after the lock was taken', () => {
    const lock = freshLock()
    writeLock(lock, 7002)

    expect(
      holderOf(
        lock,
        windows(() => new Date(Date.parse(SINCE) + 60_000).toISOString()),
      ),
    ).toBeUndefined()
  })

  it('cannot tell whether its live holder drives the feature when PowerShell fails, advising to check it runs', () => {
    const lock = freshLock()
    writeLock(lock, 7003)

    expect(() => holderOf(lock, windows(exitOne))).toThrow(
      new HolderUnknownError(
        'cannot tell whether process 7003 still drives its feature: `powershell` failed (Command failed), check that `powershell` runs',
      ),
    )
  })
})

describe('stopHolder', () => {
  it('stops the live holder of a lock with SIGTERM, and answers it', async () => {
    const lock = freshLock()
    const holder = spawn('sleep', ['30'])
    const exited = new Promise((resolve) => holder.on('exit', (_code, signal) => resolve(signal)))
    const since = new Date().toISOString()
    mkdirSync(dirname(lock), { recursive: true })
    writeFileSync(lock, JSON.stringify({ pid: holder.pid, since }))

    expect(stopHolder(lock)).toEqual({ pid: holder.pid, since })
    await expect(exited).resolves.toBe('SIGTERM')
  })

  it('answers no holder when its process ends before it is signaled', () => {
    const lock = freshLock()
    writeLock(lock, deadPid())
    const stillListed: Host = { platform: 'linux', alive: () => true, run: () => '01:00' }

    expect(stopHolder(lock, stillListed)).toBeUndefined()
  })
})

describe('stopHolder on Windows', () => {
  const startedEarly = (taskkill: () => string) => {
    const calls: string[][] = []
    const host = windows((command, args) => {
      calls.push([command, ...args])
      return command === 'taskkill' ? taskkill() : '2026-01-01T00:00:00.0000000Z'
    })
    return { host, calls }
  }

  it('kills the holder and every process it started with taskkill, and answers it', () => {
    const lock = freshLock()
    writeLock(lock, 7101)
    const { host, calls } = startedEarly(() => 'SUCCESS')

    expect(stopHolder(lock, host)).toEqual({ pid: 7101, since: SINCE })
    expect(calls.filter(([command]) => command === 'taskkill')).toEqual([['taskkill', '/PID', '7101', '/T', '/F']])
  })

  it('answers no holder when taskkill does not find its process', () => {
    const lock = freshLock()
    writeLock(lock, 7102)
    const { host } = startedEarly(() => {
      throw Object.assign(new Error('Command failed'), { status: 128 })
    })

    expect(stopHolder(lock, host)).toBeUndefined()
  })

  it('surfaces another failure of taskkill', () => {
    const lock = freshLock()
    writeLock(lock, 7103)
    const { host } = startedEarly(exitOne)

    expect(() => stopHolder(lock, host)).toThrow(expect.objectContaining({ message: 'Command failed', status: 1 }))
  })
})
