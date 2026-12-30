import { spawn } from 'node:child_process'
import { appendFileSync, existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { tempFolder } from '@bernard/testing/temp-folder'
import { describe, expect, it } from 'vitest'
import { gone } from '#cli-test/helpers/machine/processes.ts'
import { seen, written } from './changes.ts'

describe('waiting on a file', () => {
  it('returns the text of a file whose folder did not exist when the wait began', async () => {
    const file = join(tempFolder('bernard-waits-'), 'worktree', 'pids', 'shell.pid')
    const text = written(file)

    mkdirSync(join(file, '..'), { recursive: true })
    writeFileSync(file, '42\n')

    expect(await text).toBe('42\n')
  })

  it('waits for the whole text of a file written in two times', async () => {
    const file = join(tempFolder('bernard-waits-'), 'argv.txt')
    writeFileSync(file, 'run\n')
    const text = written(file, (so) => so.endsWith('--checked\n'))

    appendFileSync(file, '--checked\n')

    expect(await text).toBe('run\n--checked\n')
  })

  it('sees an empty file touched, then removed', async () => {
    const folder = tempFolder('bernard-waits-')
    const file = join(folder, 'held')
    const touched = seen(folder, () => existsSync(file))
    writeFileSync(file, '')
    await touched

    const removed = seen(folder, () => !existsSync(file))
    rmSync(file)
    await removed

    expect(existsSync(file)).toBe(false)
  })
})

describe('gone', () => {
  it('returns once the process has ended', async ({ onTestFinished }) => {
    const child = spawn('sleep', ['3600'])
    onTestFinished(() => void child.kill('SIGKILL'))
    const ended = gone(child.pid ?? 0)

    child.kill('SIGKILL')
    await ended

    expect(child.signalCode).toBe('SIGKILL')
  })
})
