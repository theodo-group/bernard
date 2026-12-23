import { execFileSync } from 'node:child_process'
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { ActorRef } from '@bernard/contracts/actor-ref'
import { id } from '@bernard/testing/ids'
import { tempFolder } from '@bernard/testing/temp-folder'
import { describe, expect, it } from 'vitest'
import { readTar } from '#cli/records/tar.ts'
import { createGitRunner } from '#cli/runners/git/git.ts'
import { done, gitRunnerSetup } from '#cli-test/helpers/suites/git-runner.ts'

describe('the files of an attempt', () => {
  it.runIf(process.platform === 'darwin')(
    'are packed without the `._` files macOS makes of their extended attributes',
    async () => {
      const dir = 'docs/features/x/.pipeline/01/implement-1'
      const cwd = tempFolder('bernard-pack-')
      execFileSync('git', ['init', '-q'], { cwd })
      mkdirSync(join(cwd, dir), { recursive: true })
      writeFileSync(join(cwd, dir, 'handoff.json'), '{}')
      execFileSync('xattr', ['-w', 'com.example.tag', 'tagged', join(cwd, dir, 'handoff.json')])
      const { place, options } = gitRunnerSetup((script) =>
        done({ stdout: execFileSync('bash', ['-c', script], { cwd, encoding: 'utf8' }) }),
      )

      const packed = await createGitRunner(place, options).packFiles(
        ActorRef.forTicket(id.FEATURE, id.FIRST_TICKET),
        dir,
      )

      expect(readTar(Buffer.from(packed, 'base64')).map(({ path }) => path)).toEqual([`${dir}/handoff.json`])
    },
  )
})
