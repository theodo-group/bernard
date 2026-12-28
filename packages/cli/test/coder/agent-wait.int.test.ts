import { chmodSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { tempFolder } from '@bernard/testing/temp-folder'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { waitForAgent } from '#cli/adapters/coder/agent.ts'
import type { RunnerEvent } from '#cli/runners/runner.ts'
import { testEnv } from '#cli-test/helpers/machine/test-env.ts'

// A fake `coder list`: the agent of demo-plan has the status and lifecycle in the file `agent`.
const FAKE_CODER = `#!/bin/sh
read status lifecycle < "$FAKE_DIR/agent"
printf '[{"name":"demo-plan","latest_build":{"status":"running","resources":[{"agents":[{"status":"%s","lifecycle_state":"%s"}]}]}}]' "$status" "$lifecycle"
`

let dir: string
let env: Record<string, string | undefined>
const agent = (state: string) => writeFileSync(join(dir, 'agent'), `${state}\n`)

beforeEach(() => {
  dir = tempFolder('factory-agent-wait-')
  writeFileSync(join(dir, 'coder'), FAKE_CODER)
  chmodSync(join(dir, 'coder'), 0o755)
  env = { ...testEnv({ fakes: [dir] }), FAKE_DIR: dir }
})

const wait = (events: RunnerEvent[], { onFatal = vi.fn(), timeout = 300 } = {}) =>
  waitForAgent('demo-plan', { emit: (event) => events.push(event), onFatal, env, timeout, every: 50, poll: 10 })

describe('waitForAgent', () => {
  it('returns once the agent is connected and its startup script is done', async () => {
    agent('connecting starting')
    const events: RunnerEvent[] = []

    // The agent gets ready only once the wait was reported, so the test does not race the clock.
    await waitForAgent('demo-plan', {
      emit: (event) => {
        events.push(event)
        agent('connected ready')
      },
      onFatal: vi.fn(),
      env,
      timeout: 5000,
      every: 50,
      poll: 10,
    })

    expect(events[0]).toMatchObject({ type: 'environment', where: 'demo-plan', action: 'wait' })
  })

  it('stops the run when the agent is not ready in time, saying how to fix it', async () => {
    agent('connected starting')
    const onFatal = vi.fn()

    await expect(wait([], { onFatal })).rejects.toThrow(
      "demo-plan's agent is not ready within 0.005 min (connected, starting): coder restart demo-plan --yes",
    )
    expect(onFatal).toHaveBeenCalledOnce()
  })

  it('stops the run at once when the agent missed the Coder connection timeout', async () => {
    agent('timeout created')
    const onFatal = vi.fn()

    await expect(wait([], { onFatal, timeout: 5000 })).rejects.toThrow(
      "demo-plan's agent did not connect within the Coder's connection timeout",
    )
    expect(onFatal).toHaveBeenCalledOnce()
  })

  it('stops the run at once when the startup script failed', async () => {
    agent('connected start_error')

    await expect(wait([])).rejects.toThrow("demo-plan's startup script failed (start_error)")
  })

  it('stops the run at once when the agent shut down', async () => {
    agent('disconnected off')

    await expect(wait([], { timeout: 5000 })).rejects.toThrow(
      "demo-plan's agent shut down (off): coder restart demo-plan --yes",
    )
  })
})
