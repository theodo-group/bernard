import { existsSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { tempFolder } from '@bernard/testing/temp-folder'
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
