import { afterEach, describe, expect, it, vi } from 'vitest'
import { type Host, killTree, StartTimeUnreadable, startOf } from './processes.ts'

const NOW = Date.parse('2026-12-18T10:00:00.000Z')

const exitOne = () => {
  throw Object.assign(new Error('Command failed'), { status: 1 })
}

function aHost(overrides: Partial<Host> = {}): Host & { calls: string[][] } {
  const calls: string[][] = []
  const run = overrides.run ?? (() => '')
  return {
    platform: 'linux',
    alive: () => true,
    ...overrides,
    run: (command, args) => {
      calls.push([command, ...args])
      return run(command, args)
    },
    calls,
  }
}

afterEach(() => {
  vi.useRealTimers()
})

describe('startOf, elsewhere than on Windows', () => {
  it('reads the start time of a live process from the time `ps` says it has run', () => {
    vi.useFakeTimers({ now: NOW })
    const host = aHost({ run: () => '  1-02:03:04\n' })

    expect(startOf(1001, host)).toBe(Date.parse('2026-12-17T07:56:56.000Z'))
    expect(host.calls).toEqual([['ps', '-o', 'etime=', '-p', '1001']])
  })

  it('reads a process run for less than a day', () => {
    vi.useFakeTimers({ now: NOW })

    expect(startOf(1002, aHost({ run: () => '05:30\n' }))).toBe(Date.parse('2026-12-18T09:54:30.000Z'))
  })

  it('dates no process later than it started, however long `ps` takes to answer', () => {
    vi.useFakeTimers({ now: NOW })
    const slow = () => {
      vi.setSystemTime(NOW + 60_000)
      return '05:30\n'
    }

    expect(startOf(1007, aHost({ run: slow }))).toBe(Date.parse('2026-12-18T09:54:30.000Z'))
  })

  it('reads `ps` again on each call', () => {
    const host = aHost({ run: () => '00:01' })
    startOf(1003, host)
    startOf(1003, host)

    expect(host.calls).toHaveLength(2)
  })

  it('answers no process, without running `ps`, for a pid no process has', () => {
    const host = aHost({ alive: () => false })

    expect(startOf(1004, host)).toBeUndefined()
    expect(host.calls).toEqual([])
  })

  it('refuses to answer for a live process whose start time `ps` fails to read, naming `ps`', () => {
    const read = () => startOf(1005, aHost({ run: exitOne }))

    expect(read).toThrow(new StartTimeUnreadable('ps', '`ps` failed (Command failed), install it where bernard runs'))
    expect(read).toThrow(expect.objectContaining({ command: 'ps' }))
  })

  it('answers no process when the process ends between the liveness check and the read', () => {
    const answers = [true, false]

    expect(startOf(1006, aHost({ alive: () => answers.shift() ?? false, run: exitOne }))).toBeUndefined()
  })
})

describe('startOf, on Windows', () => {
  it('reads the start time of a live process from PowerShell, in UTC', () => {
    const host = aHost({ platform: 'win32', run: () => '2026-12-18T09:12:34.5670000Z\r\n' })

    expect(startOf(2001, host)).toBe(Date.parse('2026-12-18T09:12:34.567Z'))
    expect(host.calls).toEqual([
      [
        'powershell.exe',
        '-NoProfile',
        '-NonInteractive',
        '-Command',
        "(Get-Process -Id 2001).StartTime.ToUniversalTime().ToString('o')",
      ],
    ])
  })

  it('does not run PowerShell again for a listing of a process whose start time it already read', () => {
    const host = aHost({ platform: 'win32', cached: true, run: () => '2026-12-18T09:12:34.0000000Z' })
    startOf(2002, host)

    expect(startOf(2002, host)).toBe(Date.parse('2026-12-18T09:12:34.000Z'))
    expect(host.calls).toHaveLength(1)
  })

  it('reads the start time afresh when the caller does not accept a cached one, whose pid may have been reused', () => {
    const times = ['2026-12-18T09:00:00.0000000Z', '2026-12-18T09:30:00.0000000Z']
    const run = () => times.shift() ?? ''
    const host = aHost({ platform: 'win32', run })
    startOf(2007, { ...host, cached: true })

    expect(startOf(2007, host)).toBe(Date.parse('2026-12-18T09:30:00.000Z'))
    expect(host.calls).toHaveLength(2)
  })

  it('forgets a start time once its process is gone, and reads the next process with that pid afresh', () => {
    const times = ['2026-12-18T09:00:00.0000000Z', '2026-12-18T09:30:00.0000000Z']
    const living = [true, false, true]
    const host = aHost({
      platform: 'win32',
      cached: true,
      alive: () => living.shift() ?? true,
      run: () => times.shift() ?? '',
    })
    startOf(2003, host)

    expect(startOf(2003, host)).toBeUndefined()
    expect(startOf(2003, host)).toBe(Date.parse('2026-12-18T09:30:00.000Z'))
    expect(host.calls).toHaveLength(2)
  })

  it('refuses to answer for a live process whose start time PowerShell fails to read, advising to check it runs', () => {
    const read = () => startOf(2004, aHost({ platform: 'win32', run: exitOne }))

    expect(read).toThrow(
      new StartTimeUnreadable('powershell', '`powershell` failed (Command failed), check that `powershell` runs'),
    )
    expect(read).toThrow(expect.objectContaining({ command: 'powershell' }))
  })

  it('refuses to answer for a live process whose start time PowerShell prints as no time', () => {
    expect(() => startOf(2005, aHost({ platform: 'win32', run: () => '\r\n' }))).toThrow(
      new StartTimeUnreadable(
        'powershell',
        '`powershell` failed (it printed "", not a time), check that `powershell` runs',
      ),
    )
  })

  it('answers no process when the process ends between the liveness check and the PowerShell read', () => {
    const answers = [true, false]

    expect(
      startOf(2006, aHost({ platform: 'win32', alive: () => answers.shift() ?? false, run: exitOne })),
    ).toBeUndefined()
  })
})

describe('killTree', () => {
  it('kills a process and its descendants with taskkill on Windows', () => {
    const host = aHost({ platform: 'win32' })

    expect(killTree(3001, host)).toBe('killed')
    expect(host.calls).toEqual([['taskkill', '/PID', '3001', '/T', '/F']])
  })

  it('answers gone for a process taskkill does not find', () => {
    const notFound = () => {
      throw Object.assign(new Error('Command failed'), { status: 128 })
    }

    expect(killTree(3002, aHost({ platform: 'win32', run: notFound }))).toBe('gone')
  })

  it('surfaces another failure of taskkill', () => {
    expect(() => killTree(3003, aHost({ platform: 'win32', run: exitOne }))).toThrow(
      expect.objectContaining({ message: 'Command failed', status: 1 }),
    )
  })

  it('leaves the process to its caller elsewhere than on Windows, without running a command', () => {
    const host = aHost({ platform: 'darwin' })

    expect(killTree(3004, host)).toBe('unsupported')
    expect(host.calls).toEqual([])
  })
})
