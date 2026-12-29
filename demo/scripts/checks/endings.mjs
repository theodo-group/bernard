#!/usr/bin/env node
// Checks the replay's trace for the endings of ADR-0056 and ADR-0080: a ticket that ended on `merge` (its `land` step
// passed), one that ended on `report`, and the feature's downstream, which ran `ready-for-review` on the feature's branch.
// A ticket's `ready-for-review` is a step before its ending, never its last. Prints each, and exits 1 when one is failures
// or a ticket's last passed step is `ready-for-review--publish`.
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

const [out] = process.argv.slice(2)
if (!out) {
  console.error('usage: endings.mjs <run directory>')
  process.exit(2)
}

const passed = readFileSync(join(out, 'events.jsonl'), 'utf8')
  .split('\n')
  .filter(Boolean)
  .map((line) => JSON.parse(line))
  .filter((event) => event.type === 'step.end' && event.outcome?.result === 'passed')

const isTicket = (where) => /-\d+$/.test(where)
const endings = [
  ['a ticket ends on merge: its `merge--land` landed the branch', (e) => isTicket(e.where) && e.step === 'merge--land'],
  ['a ticket ends on report: its `report` landed no code', (e) => isTicket(e.where) && e.step === 'report'],
  [
    "the feature's downstream ends on ready-for-review, once every ticket is done",
    (e) => !isTicket(e.where) && e.step === 'ready-for-review--publish',
  ],
]

const where = (found) => [...new Set(found.map((e) => e.where))].join(', ')
let failures = 0
for (const [label, matches] of endings) {
  const found = passed.filter(matches)
  if (found.length === 0) {
    console.error(`✗ ${label}: no such step passed in the trace`)
    failures++
  } else {
    console.log(`✓ ${label}: ${where(found)}`)
  }
}
const lastPassed = new Map(passed.filter((e) => isTicket(e.where)).map((e) => [e.where, e]))
const readyTickets = [...lastPassed.values()].filter((e) => e.step === 'ready-for-review--publish')
if (readyTickets.length === 0) {
  console.log('✓ no ticket ends on ready-for-review')
} else {
  console.error(`✗ a ticket ended on ready-for-review, which only a feature ends on: ${where(readyTickets)}`)
  failures++
}
process.exit(failures === 0 ? 0 : 1)
