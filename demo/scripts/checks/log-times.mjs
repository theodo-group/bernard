#!/usr/bin/env node
// Checks the replay's attempt logs for their line times: every non-empty line of an attempt's `.log` starts with an ISO
// stamp, and no line of its raw output (`.jsonl`) does. Prints each line that breaks it, and exits 1 when the run holds no log.
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

const [out] = process.argv.slice(2)
if (!out) {
  console.error('usage: log-times.mjs <run directory>')
  process.exit(2)
}

const { splitStamp } = await import(
  join(import.meta.dirname, '..', '..', '..', 'packages', 'telemetry', 'src', 'log-stamp.ts')
)
const stamped = (text) => splitStamp(text).at !== undefined

const files = (dir) =>
  readdirSync(dir, { withFileTypes: true }).flatMap((entry) =>
    entry.isDirectory() ? files(join(dir, entry.name)) : [join(dir, entry.name)],
  )

const lines = (file) =>
  readFileSync(file, 'utf8')
    .split('\n')
    .map((text, index) => ({ file, number: index + 1, text }))
    .filter(({ text }) => text !== '')

const all = files(join(out, 'attempts'))
const logs = all.filter((file) => file.endsWith('.log'))
if (logs.length === 0) {
  console.error('✗ no attempt log in the run')
  process.exit(1)
}

const unstamped = logs.flatMap(lines).filter(({ text }) => !stamped(text))
const stampedOutput = all
  .filter((file) => file.endsWith('.jsonl'))
  .flatMap(lines)
  .filter(({ text }) => stamped(text))

for (const { file, number } of unstamped) {
  console.error(`✗ ${file}:${number}: a log line with no time`)
}
for (const { file, number } of stampedOutput) {
  console.error(`✗ ${file}:${number}: a raw output line with a time`)
}
if (unstamped.length > 0 || stampedOutput.length > 0) {
  process.exit(1)
}
console.log(`✓ ${logs.length} attempt logs, every line stamped, and no raw output stamped`)
