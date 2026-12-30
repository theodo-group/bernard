import { existsSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { tempFolder } from '@bernard/testing/temp-folder'
import { withSignal } from '@bernard/testing/waits'
import { describe, expect, it } from 'vitest'
import { bernardCli } from '#cli-test/helpers/runs/bernard-cli.ts'

describe('reached on a started bernard', () => {
  it('returns when the condition becomes true in the check during which the process ends', async () => {
    const cli = bernardCli(tempFolder('bernard-reached-'), {})
    const started = cli.start(['--version'])
    let checks = 0

    await started.reached(
      async () => {
        checks += 1
        await started.closed
        return checks > 1
      },
      { what: 'the condition', signals: [] },
    )

    expect(checks).toBe(2)
  })

  it('throws ended before when the condition stays false once the process has ended', async () => {
    const cli = bernardCli(tempFolder('bernard-reached-'), {})
    const started = cli.start(['--version'])
    let checks = 0

    const waited = started.reached(
      async () => {
        checks += 1
        await started.closed
        return false
      },
      { what: 'the condition', signals: [] },
    )

    await expect(waited).rejects.toThrow('bernard --version ended before the condition')
    expect(checks).toBe(2)
  })

  it('checks again on a change in a signal folder, while the process prints nothing', async ({ onTestFinished }) => {
    const folder = tempFolder('bernard-reached-')
    const cli = bernardCli(folder, {})
    onTestFinished(cli.stopAll)
    const started = cli.start(['--version'])
    started.child.kill('SIGSTOP')
    const file = join(folder, 'pushed')
    let checks = 0

    const waited = started.reached(
      () => {
        checks += 1
        return existsSync(file)
      },
      { what: 'the file', signals: [folder] },
    )
    expect(checks).toBe(1)
    writeFileSync(file, '')

    await waited
    expect(started.output()).toBe('')
  })
})

describe('the end of a started bernard', () => {
  it('is named, with what bernard printed, in the error of a test that hangs on it', async ({ onTestFinished }) => {
    const cli = bernardCli(tempFolder('bernard-closed-'), {})
    onTestFinished(cli.stopAll)
    const started = cli.start(['--version'])
    started.child.kill('SIGSTOP')
    const test = new AbortController()
    const timedOut = new Error('Test timed out')

    await withSignal(test.signal, async () => {
      void started.closed
    })
    test.abort(timedOut)

    expect(timedOut.message).toContain('It was waiting for bernard --version to end')
  })
})
