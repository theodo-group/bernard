#!/usr/bin/env node
// Checks a recording of the workspaces of a run against the workspace limit: each line is `<epoch ms> start|end
// <workspace>`. Prints the most workspaces that ran at once, and exits 1 when they were more than the limit, naming
// them, or when the recording holds no workspace or a line it cannot read.
import { readFileSync } from 'node:fs'

const [recording, limitArg] = process.argv.slice(2)
const limit = Number(limitArg)
if (!recording || !Number.isInteger(limit) || limit < 1) {
  console.error('usage: workspaces-at-once.mjs <recording> <limit>')
  process.exit(2)
}

const LINE = /^(\d+) (start|end) (\S+)$/
const events = []
for (const [index, text] of readFileSync(recording, 'utf8').split('\n').entries()) {
  if (text === '') {
    continue
  }
  const match = LINE.exec(text)
  if (match === null) {
    console.error(`✗ ${recording}:${index + 1}: not \`<epoch ms> start|end <workspace>\`: ${text}`)
    process.exit(1)
  }
  events.push({ at: Number(match[1]), action: match[2], workspace: match[3] })
}
if (!events.some(({ action }) => action === 'start')) {
  console.error('✗ no workspace in the recording')
  process.exit(1)
}

// A workspace that ends in the same millisecond as another starts has freed its slot first.
events.sort((a, b) => a.at - b.at || (a.action === b.action ? 0 : a.action === 'end' ? -1 : 1))
const running = new Set()
let most = { count: 0, at: 0, workspaces: [] }
for (const { at, action, workspace } of events) {
  if (action === 'end') {
    running.delete(workspace)
    continue
  }
  running.add(workspace)
  if (running.size > most.count) {
    most = { count: running.size, at, workspaces: [...running] }
  }
}

if (most.count > limit) {
  console.error(
    `✗ ${most.count} workspaces ran at once at ${new Date(most.at).toISOString()}, over the limit of ${limit}: ${most.workspaces.join(', ')}`,
  )
  process.exit(1)
}
console.log(`✓ at most ${most.count} workspaces ran at once, within the limit of ${limit}`)
