import { tempFolder } from '@bernard/testing/temp-folder'
import { describe, expect, it } from 'vitest'
import { bernardCli } from '#cli-test/helpers/runs/bernard-cli.ts'

const WITHIN = { what: 'the condition', timeout: 10_000 }

describe('until on a started bernard', () => {
  it('returns when the condition becomes true in the check during which the process ends', async () => {
    const cli = bernardCli(tempFolder('bernard-until-'), {})
    const started = cli.start(['--version'])
    let checks = 0

    await started.until(async () => {
      checks += 1
      await started.closed
      return checks > 1
    }, WITHIN)

    expect(checks).toBe(2)
  })

  it('throws ended before when the condition stays false once the process has ended', async () => {
    const cli = bernardCli(tempFolder('bernard-until-'), {})
    const started = cli.start(['--version'])
    let checks = 0

    const waited = started.until(async () => {
      checks += 1
      await started.closed
      return false
    }, WITHIN)

    await expect(waited).rejects.toThrow('bernard --version ended before the condition')
    expect(checks).toBe(2)
  })
})
