import { spawnSync } from 'node:child_process'
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { tempFolder } from '@bernard/testing/temp-folder'
import { expect, it } from 'vitest'
import { BLOCKED_TOOLS, blockedTools, blockTools } from '#cli-test/helpers/machine/blocked-tools.ts'
import { testEnv } from '#cli-test/helpers/machine/test-env.ts'

const found = (tool: string, env?: { PATH: string }) =>
  spawnSync('bash', ['-c', `command -v ${tool}`], { encoding: 'utf8', ...(env && { env }) }).stdout.trim()

it.each(BLOCKED_TOOLS)('blocks %s on the PATH of the process and on the one a test builds', (tool) => {
  const blocked = join(blockedTools.bin, tool)

  expect([found(tool), found(tool, testEnv())]).toEqual([blocked, blocked])
})

it('finds the fake of a test before the blocked tool', () => {
  const fakes = tempFolder('bernard-fakes-')
  writeFileSync(join(fakes, 'claude'), '#!/bin/sh\n', { mode: 0o755 })

  expect(found('claude', testEnv({ fakes: [fakes] }))).toBe(join(fakes, 'claude'))
})

it('refuses the calls of a blocked tool, even one whose failure went unnoticed', () => {
  const blocked = blockTools()
  blocked.refuseCalls()

  expect(spawnSync(join(blocked.bin, 'claude'), ['-p', 'ok']).status).toBe(1)
  expect(blocked.refuseCalls).toThrow(/reached tools they do not fake[\s\S]*claude -p ok/)
})
