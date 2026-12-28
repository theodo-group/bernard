#!/usr/bin/env node
// Checks the replay's trace for the tickets handoff each ticket's steps read: the last passed `tickets` attempt
// handed off the app's own `sharedRisk` field, and the first step of every ticket, the app's `shared-risk` script, got
// that attempt's folder in its request's `ticketsHandoffDir` and handed off the `sharedRisk` it read from the copy of
// `handoff.json` the runner placed there, in the ticket's working copy. Prints each ticket's first step, the folder and
// the risk, and exits 1 when the field is empty, when a ticket the tickets attempt returned started no step, or when its first step names another
// folder or none, did not pass, or handed off another risk or none.
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

const [out] = process.argv.slice(2)
if (!out) {
  console.error('usage: tickets-handoff.mjs <run directory>')
  process.exit(2)
}

const { feature } = JSON.parse(readFileSync(join(out, 'run.json'), 'utf8'))
const events = readFileSync(join(out, 'events.jsonl'), 'utf8')
  .split('\n')
  .filter(Boolean)
  .map((line) => JSON.parse(line))

const ticketsEnd = events.findLast(
  (event) =>
    event.type === 'step.end' &&
    event.ticket === undefined &&
    event.step === 'tickets' &&
    event.outcome?.result === 'passed',
)
if (ticketsEnd === undefined) {
  console.error('✗ no passed tickets step in the trace')
  process.exit(1)
}
const risk = ticketsEnd.handoff?.sharedRisk
if (typeof risk !== 'string' || risk.trim() === '') {
  console.error(`✗ tickets #${ticketsEnd.attempt} handed off no sharedRisk`)
  process.exit(1)
}
console.log(`  tickets #${ticketsEnd.attempt} handed off sharedRisk: ${risk}`)

const folder = `/${feature}/.pipeline/feature/tickets-${ticketsEnd.attempt}`
const firsts = new Map()
for (const event of events) {
  if (event.type === 'step.start' && event.ticket !== undefined && !firsts.has(event.ticket)) {
    firsts.set(event.ticket, event)
  }
}
const expected = (ticketsEnd.outcome.tickets ?? []).map((ticket) => ticket.id)
if (expected.length === 0) {
  console.error(`✗ tickets #${ticketsEnd.attempt} returned no tickets`)
  process.exit(1)
}
const endOf = ({ ticket, step, attempt }) =>
  events.find(
    (event) => event.type === 'step.end' && event.ticket === ticket && event.step === step && event.attempt === attempt,
  )
let failed = false
for (const ticket of expected) {
  const start = firsts.get(ticket)
  if (start === undefined) {
    console.error(`✗ ticket ${ticket}: no step started`)
    failed = true
    continue
  }
  const { step, request } = start
  const dir = request.ticketsHandoffDir
  if (typeof dir !== 'string' || !dir.endsWith(folder)) {
    console.error(
      `✗ ticket ${ticket}: ${step} got ${dir ?? 'no ticketsHandoffDir'}, not the folder of tickets #${ticketsEnd.attempt}`,
    )
    failed = true
    continue
  }
  const end = endOf(start)
  const read = end?.handoff?.sharedRisk
  if (end?.outcome?.result !== 'passed') {
    console.error(`✗ ticket ${ticket}: ${step} did not pass reading ${dir}/handoff.json`)
    failed = true
  } else if (read !== risk) {
    console.error(
      `✗ ticket ${ticket}: ${step} read sharedRisk ${read ?? 'none'} from ${dir}/handoff.json, not: ${risk}`,
    )
    failed = true
  } else {
    console.log(`✓ ticket ${ticket}: ${step} read sharedRisk from ${dir}/handoff.json`)
  }
}
process.exit(failed ? 1 : 0)
