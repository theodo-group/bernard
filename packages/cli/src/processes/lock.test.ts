import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { basename, dirname } from 'node:path'
import { FeatureName } from '@bernard/contracts/ids'
import { id } from '@bernard/testing/ids'
import { tempFolder } from '@bernard/testing/temp-folder'
import { describe, expect, it } from 'vitest'
import {
  adoptLock,
  FeatureHeldError,
  HolderUnknownError,
  handLock,
  heldFeatures,
  holderOf,
  LockHeldError,
  lockOf,
  stopHolder,
  takeLock,
} from './lock.ts'
import { type Host, localHost } from './processes.ts'

const refused = ({ pid }: { pid: number }) => `held by ${pid}`

function freshLock(): string {
  return lockOf({ root: tempFolder('lock-'), scratch: 'tmp' }, id.FEATURE)
}

const SINCE = new Date().toISOString()

function writeLock(lock: string, pid: number): void {
  mkdirSync(dirname(lock), { recursive: true })
  writeFileSync(lock, JSON.stringify({ pid, since: SINCE }))
}

// Warning: above the highest pid of Linux and macOS, so no process ever has it.
const DEAD_PID = 2 ** 30

const exitOne = () => {
  throw Object.assign(new Error('Command failed'), { status: 1 })
}

const failingPs: Host = { ...localHost, run: exitOne }

const windows = (run: Host['run']): Host => ({ platform: 'win32', alive: () => true, run })

const pidIn = (lock: string): number | undefined =>
  existsSync(lock) ? JSON.parse(readFileSync(lock, 'utf8')).pid : undefined

describe('takeLock', () => {
  it('takes a free feature for this process, and gives it back on release', () => {
    const lock = freshLock()
    const release = takeLock(lock, { refused })
    expect(pidIn(lock)).toBe(process.pid)
    release()
    expect(existsSync(lock)).toBe(false)
    expect(readdirSync(dirname(lock))).toEqual([])
  })

  it('refuses a feature a live process holds, naming it, and leaves its lock as it was', () => {
    const lock = freshLock()
    writeLock(lock, process.ppid)
    expect(() => takeLock(lock, { refused })).toThrow(new LockHeldError(`held by ${process.ppid}`))
    expect(JSON.parse(readFileSync(lock, 'utf8')).pid).toBe(process.ppid)
    expect(readdirSync(dirname(lock))).toEqual(['invoices.lock'])
  })

  it('refuses a lock a live process holds with a generic error, not a feature held one', () => {
    const lock = freshLock()
    writeLock(lock, process.ppid)
    const refusal = () => takeLock(lock, { refused })
    expect(refusal).toThrow(LockHeldError)
    expect(refusal).not.toThrow(FeatureHeldError)
  })

  it('refuses with the error the caller names', () => {
    const lock = freshLock()
    writeLock(lock, process.ppid)
    expect(() => takeLock(lock, { refused, heldError: FeatureHeldError })).toThrow(FeatureHeldError)
  })

  it('takes over a feature whose holder is gone', () => {
    const lock = freshLock()
    writeLock(lock, DEAD_PID)
    const release = takeLock(lock, { refused })
    expect(pidIn(lock)).toBe(process.pid)
    release()
  })

  it('leaves on release a lock another process took since', () => {
    const lock = freshLock()
    const release = takeLock(lock, { refused })
    writeLock(lock, process.ppid)
    release()
    expect(pidIn(lock)).toBe(process.ppid)
  })
})

describe('handLock', () => {
  it('hands a lock this process holds to the process named, which then holds it', () => {
    const lock = freshLock()
    takeLock(lock, { refused })

    handLock(lock, process.ppid)

    expect(pidIn(lock)).toBe(process.ppid)
    expect(holderOf(lock)?.pid).toBe(process.ppid)
    expect(readdirSync(dirname(lock))).toEqual([basename(lock)])
  })

  it('leaves a lock another process holds as it was', () => {
    const lock = freshLock()
    writeLock(lock, process.ppid)

    handLock(lock, DEAD_PID)

    expect(JSON.parse(readFileSync(lock, 'utf8'))).toEqual({ pid: process.ppid, since: SINCE })
  })

  it('writes no lock where none is held', () => {
    const lock = freshLock()

    handLock(lock, process.ppid)

    expect(existsSync(lock)).toBe(false)
  })
})

describe('adoptLock', () => {
  it('adopts a lock this process holds, and gives it back on release', () => {
    const lock = freshLock()
    takeLock(lock, { refused })

    const release = adoptLock(lock)
    release?.()

    expect(release).toBeDefined()
    expect(existsSync(lock)).toBe(false)
  })

  it('adopts a lock the process that launched this one holds, which this process then holds', () => {
    const lock = freshLock()
    writeLock(lock, process.ppid)

    const release = adoptLock(lock, process.ppid)

    expect(release).toBeDefined()
    expect(pidIn(lock)).toBe(process.pid)
    release?.()
    expect(existsSync(lock)).toBe(false)
  })

  it('leaves a lock a process other than its launcher holds', () => {
    const lock = freshLock()
    writeLock(lock, process.ppid)

    expect(adoptLock(lock, process.pid + 1)).toBeUndefined()
    expect(adoptLock(lock)).toBeUndefined()
    expect(pidIn(lock)).toBe(process.ppid)
  })

  it('adopts no lock that is not held', () => {
    expect(adoptLock(freshLock(), process.ppid)).toBeUndefined()
  })
})

describe('heldFeatures', () => {
  it('lists each feature a live process drives, with its process, and not one whose holder is gone', () => {
    const root = tempFolder('lock-')
    writeLock(lockOf({ root, scratch: 'tmp' }, id.FEATURE), process.ppid)
    writeLock(lockOf({ root, scratch: 'tmp' }, FeatureName.parse('payroll')), DEAD_PID)

    expect(heldFeatures(root, 'tmp')).toEqual([{ feature: id.FEATURE, driver: { pid: process.ppid, since: SINCE } }])
  })

  it('lists no feature whose lock names a pid a process started after the lock was taken', () => {
    const root = tempFolder('lock-')
    const lock = lockOf({ root, scratch: 'tmp' }, id.FEATURE)
    mkdirSync(dirname(lock), { recursive: true })
    writeFileSync(lock, JSON.stringify({ pid: process.pid, since: '2026-01-01T00:00:00.000Z' }))

    expect(heldFeatures(root, 'tmp')).toEqual([])
  })

  it('lists no feature in a project that never took a lock', () => {
    expect(heldFeatures(tempFolder('lock-'), 'tmp')).toEqual([])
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

    expect(() => takeLock(lock, { refused, host: failingPs })).toThrow(HolderUnknownError)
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
    const release = takeLock(lock, { refused, host: endingHolder() })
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
  it('answers no holder when its process ends before it is signaled', () => {
    const lock = freshLock()
    writeLock(lock, DEAD_PID)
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
