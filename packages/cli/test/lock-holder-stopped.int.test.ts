import { spawn } from 'node:child_process'
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { id } from '@bernard/testing/ids'
import { describe, expect, it } from 'vitest'
import { lockOf, stopHolder } from '#cli/lock.ts'

describe('the holder of a feature’s lock', () => {
  it('is stopped with SIGTERM while it lives, and answered', async () => {
    const lock = lockOf({ root: mkdtempSync(join(tmpdir(), 'lock-')), scratch: 'tmp' }, id.FEATURE)
    const holder = spawn('sleep', ['30'])
    const exited = new Promise((resolve) => holder.on('exit', (_code, signal) => resolve(signal)))
    const since = new Date().toISOString()
    mkdirSync(dirname(lock), { recursive: true })
    writeFileSync(lock, JSON.stringify({ pid: holder.pid, since }))

    expect(stopHolder(lock)).toEqual({ pid: holder.pid, since })
    await expect(exited).resolves.toBe('SIGTERM')
  })
})
