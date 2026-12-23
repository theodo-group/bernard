import { type ChildProcess, spawn } from 'node:child_process'
import { rmSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { join } from 'node:path'
import { tempFolder } from '@bernard/testing/temp-folder'

const SCRIPTS = join(import.meta.dirname, '../../../../../demo/scripts/stubs')

const STUBS = {
  jira: { prefix: 'JIRA', ready: '/__issues' },
  github: { prefix: 'GITHUB', ready: '/__issues' },
  asana: { prefix: 'ASANA', ready: '/__tasks' },
} as const

/**
 * Starts a tracker stub of the demo, `demo/scripts/stubs/<name>-stub.mjs`, on a free port, with `env` and its port and state
 * variables. `state`, when given, is written to its state file first: without it the stub seeds that file.
 */
export async function startDemoStub({
  name,
  env,
  state,
}: {
  name: keyof typeof STUBS
  env: Record<string, string>
  state?: unknown
}): Promise<{ url: string; stop: () => void }> {
  const { prefix, ready } = STUBS[name]
  const dir = tempFolder(`${name}-stub-`)
  const file = join(dir, 'state.json')
  if (state !== undefined) {
    writeFileSync(file, JSON.stringify(state))
  }
  const probe = createServer()
  await new Promise<void>((resolve) => probe.listen(0, '127.0.0.1', resolve))
  const address = probe.address()
  const port = typeof address === 'object' && address !== null ? address.port : 0
  await new Promise((resolve) => probe.close(resolve))
  const stub: ChildProcess = spawn(process.execPath, [join(SCRIPTS, `${name}-stub.mjs`)], {
    env: {
      // biome-ignore lint/style/noProcessEnv: the stub runs on the machine's PATH
      PATH: process.env.PATH,
      ...env,
      [`${prefix}_STUB_PORT`]: String(port),
      [`${prefix}_STUB_STATE`]: file,
    },
    stdio: 'ignore',
  })
  const url = `http://127.0.0.1:${port}`
  const stop = () => {
    stub.kill()
    rmSync(dir, { recursive: true, force: true })
  }
  for (let attempt = 0; attempt < 50; attempt++) {
    if (
      await fetch(`${url}${ready}`).then(
        (response) => response.ok,
        () => false,
      )
    ) {
      return { url, stop }
    }
    await new Promise((resolve) => setTimeout(resolve, 100))
  }
  stop()
  throw new Error(`the ${name} stub did not start`)
}
