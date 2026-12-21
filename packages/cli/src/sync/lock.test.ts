import { existsSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setTimeout } from 'node:timers/promises'
import { describe, expect, it } from 'vitest'
import { SyncBusyError, withSyncLock } from './lock.ts'

const lockPath = () => join(mkdtempSync(join(tmpdir(), 'factory-lock-')), 'sync.lock')

// Above the highest pid of Linux and macOS: no process has it.
const GONE = 2 ** 30

describe('withSyncLock', () => {
  it('runs two syncs one after the other, and releases the lock', async () => {
    const lock = lockPath()
    const steps: string[] = []
    const run = (name: string) =>
      withSyncLock(lock, {
        run: async () => {
          steps.push(`${name} starts`)
          await setTimeout(50)
          steps.push(`${name} ends`)
        },
      })
    await Promise.all([run('a'), run('b')])
    expect(steps).toEqual(['a starts', 'a ends', 'b starts', 'b ends'])
    expect(existsSync(lock)).toBe(false)
  })

  it('releases the lock when the sync throws', async () => {
    const lock = lockPath()
    await expect(withSyncLock(lock, { run: () => Promise.reject(new Error('render')) })).rejects.toThrow('render')
    expect(existsSync(lock)).toBe(false)
  })

  it('takes over the lock of a sync whose process is gone', async () => {
    const lock = lockPath()
    writeFileSync(lock, String(GONE))
    expect(await withSyncLock(lock, { run: async () => 'synced', waitMs: 0 })).toBe('synced')
    expect(existsSync(lock)).toBe(false)
  })

  it('gives up on a sync whose process still runs, naming it, and leaves its lock', async () => {
    const lock = lockPath()
    writeFileSync(lock, String(process.ppid))
    await expect(withSyncLock(lock, { run: async () => 'synced', waitMs: 200 })).rejects.toThrow(SyncBusyError)
    await expect(withSyncLock(lock, { run: async () => 'synced', waitMs: 0 })).rejects.toThrow(
      `process ${process.ppid}`,
    )
    expect(existsSync(lock)).toBe(true)
  })
})
