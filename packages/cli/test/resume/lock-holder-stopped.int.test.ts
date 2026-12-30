import { spawn } from 'node:child_process'
import { mkdirSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'
import { id } from '@bernard/testing/ids'
import { tempFolder } from '@bernard/testing/temp-folder'
import { waiting } from '@bernard/testing/waits'
import { describe, expect, it } from 'vitest'
import { lockOf, stopHolder } from '#cli/processes/lock.ts'

describe('the holder of a feature’s lock', () => {
  it('is stopped with SIGTERM while it lives, and answered', async ({ onTestFinished }) => {
    const lock = lockOf({ root: tempFolder('lock-'), scratch: 'tmp' }, id.FEATURE)
    const holder = spawn('sleep', ['3600'])
    onTestFinished(() => void holder.kill('SIGKILL'))
    const exited = new Promise((resolve) => holder.on('exit', (_code, signal) => resolve(signal)))
    const since = new Date().toISOString()
    mkdirSync(dirname(lock), { recursive: true })
    writeFileSync(lock, JSON.stringify({ pid: holder.pid, since }))

    expect(stopHolder(lock)).toEqual({ pid: holder.pid, since })
    expect(
      await waiting(
        () => 'the holder to end',
        () => exited,
      ),
    ).toBe('SIGTERM')
  })
})
