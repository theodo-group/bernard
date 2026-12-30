import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { tempFolder } from '@bernard/testing/temp-folder'
import { expect, it } from 'vitest'
import { localRunner, machine, project } from '#cli-test/helpers/projects/local-project.ts'

it('the local runner accepts a `timeout` that ends its check, on a machine too slow to run it in a second', async () => {
  const bin = tempFolder('bernard-slow-true-')
  writeFileSync(join(bin, 'true'), '#!/bin/sh\nexec sleep 3600\n', { mode: 0o755 })

  const { ready } = localRunner(project(), { env: { ...machine, PATH: `${bin}:${machine.PATH}` } })

  await expect(ready).resolves.toBeDefined()
})
