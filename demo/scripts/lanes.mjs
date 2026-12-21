#!/usr/bin/env node
// Checks the replay's trace for a parallel step's lanes running at once: in some ticket, two lanes of one parallel
// step started before either ended. Prints each pair it found, and exits 1 when the trace holds no lane, or none overlap.
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

const [out] = process.argv.slice(2)
if (!out) {
  console.error('usage: lanes.mjs <run directory>')
  process.exit(2)
}

const events = readFileSync(join(out, 'events.jsonl'), 'utf8')
  .split('\n')
  .filter(Boolean)
  .map((line) => JSON.parse(line))

const attempts = new Map()
for (const event of events) {
  const key = `${event.ticket ?? '-'}:${event.step}:${event.attempt}`
  if (event.type === 'step.start' && event.request?.laneOf !== undefined) {
    attempts.set(key, {
      ticket: event.ticket,
      step: event.step,
      laneOf: event.request.laneOf,
      start: Date.parse(event.at),
    })
  }
  if (event.type === 'step.end' && attempts.has(key)) {
    attempts.get(key).end = Date.parse(event.at)
  }
}

const ended = [...attempts.values()].filter((attempt) => attempt.end !== undefined)
if (ended.length === 0) {
  console.error('✗ no lane in the trace: the parallel step did not run')
  process.exit(1)
}

const overlaps = []
for (const [i, a] of ended.entries()) {
  for (const b of ended.slice(i + 1)) {
    if (a.ticket === b.ticket && a.laneOf === b.laneOf && a.step !== b.step && a.start < b.end && b.start < a.end) {
      overlaps.push(`${a.ticket ?? 'feature'}: ${a.step} and ${b.step} of ${a.laneOf} ran at once`)
    }
  }
}
if (overlaps.length === 0) {
  console.error('✗ no two lanes of a parallel step overlap in the trace')
  process.exit(1)
}
for (const line of overlaps) {
  console.log(`✓ ${line}`)
}
