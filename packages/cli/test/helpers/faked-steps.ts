import { chmodSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { calls, installFake, type Scenario, writeScenario } from '#cli-test/fake-forges.ts'
import type { FakeClaude } from './fake-claude.ts'

const BIN = fileURLToPath(new URL('../../../../dist/bin.mjs', import.meta.url))

const IMPLEMENTED = {
  criteria: [{ criterion: 'It is fixed.', tests: [] }],
  findingsFrom: null,
  verdicts: [],
  checks: { command: 'true', green: true },
}

const REVIEWED = {
  bundle: 'tmp/bundle.md',
  reviewers: ['review-quality', 'review-security-bugs', 'review-tests'].map((reviewer) => ({
    reviewer,
    files: 1,
    reviewed: 1,
  })),
  findings: [],
  counts: { blocking: 0, major: 0, minor: 0, nit: 0 },
}

export function fakeSteps({ root, claude }: { root: string; claude: FakeClaude }, scenario: Scenario) {
  const state = join(root, 'forge')
  const fakes = join(root, 'fakes')
  const command = (name: string, line: string) => {
    writeFileSync(join(claude.bin, name), `#!/bin/sh\n${line} "$@"\n`)
    chmodSync(join(claude.bin, name), 0o755)
  }
  installFake('gh', { bin: fakes, state })
  writeScenario(state, scenario)
  // Warning: the runner passes the steps only the variables it knows, so the fake's own is set by a wrapper.
  command('gh', `FAKE_FORGE='${state}' exec '${process.execPath}' '${join(fakes, 'gh')}'`)
  command('bernard', `exec '${process.execPath}' '${BIN}'`)
  for (const skill of ['implement', 'upgrade-dependencies', 'address-comments', 'improve-app', 'improve-tests']) {
    claude.handOff(skill, IMPLEMENTED)
  }
  claude.handOff('code-review', REVIEWED)
  for (const step of ['app-hygiene', 'test-hygiene']) {
    claude.handOff(step, { summary: 'Nothing to fix.', read: [], skipped: ['**'], findings: [] })
  }
  return () => calls(state)
}
