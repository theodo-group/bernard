#!/usr/bin/env node
// Checks the replay's trace for the reports a dependent reads (ADR-0080): every ticket that depends on a ticket ending
// on `report`, such as ticket 05 on the spike 04, started after the `DONE` of each ticket it depends on (for a report, its last passed report step, which the actor settles before the pulse traces `ticket.done`), from the
// feature's branch, never a ticket's, and its first step's request named in `reports` the last passed attempt of each
// such dependency's report step. Prints each dependent, and exits 1 when no ticket depends on a report, or when one
// started early, from another branch, or with other reports.
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

const [out] = process.argv.slice(2)
if (!out) {
  console.error('usage: dependency-reports.mjs <run directory>')
  process.exit(2)
}

const { feature } = JSON.parse(readFileSync(join(out, 'run.json'), 'utf8'))
const events = readFileSync(join(out, 'events.jsonl'), 'utf8')
  .split('\n')
  .filter(Boolean)
  .map((line) => JSON.parse(line))

const tickets = events.findLast((event) => event.type === 'tickets')?.tickets ?? []
const isReport = (step) => step === 'report' || step.endsWith('--report')
const reports = new Map()
for (const [at, event] of events.entries()) {
  if (
    event.type === 'step.end' &&
    event.ticket !== undefined &&
    isReport(event.step) &&
    event.outcome?.result === 'passed'
  ) {
    reports.set(event.ticket, { step: event.step, attempt: event.attempt, at })
  }
}

const dependents = tickets.filter((ticket) => ticket.dependsOn.some((id) => reports.has(id)))
if (dependents.length === 0) {
  console.error('✗ no ticket depends on a ticket that ended on report')
  process.exit(1)
}

const problemsOf = (ticket) => {
  const index = events.findIndex((event) => event.type === 'step.start' && event.ticket === ticket.id)
  if (index === -1) {
    return ['no step started']
  }
  const { step, request } = events[index]
  const problems = []
  for (const id of ticket.dependsOn) {
    const done = reports.has(id)
      ? reports.get(id).at
      : events.findIndex((event) => event.type === 'ticket.done' && event.ticket === id)
    if (done === -1 || done > index) {
      problems.push(`${step} started before the DONE of ${id}`)
    }
  }
  if (request.featureBranch === undefined || request.baseBranch !== request.featureBranch) {
    problems.push(`${step} started from ${request.baseBranch}, not the feature's branch ${request.featureBranch}`)
  }
  const expected = ticket.dependsOn.filter((id) => reports.has(id))
  const got = request.reports ?? []
  const matches = (id) => {
    const { step: reportStep, attempt } = reports.get(id)
    return got.some(
      (report) =>
        report.ticket === id &&
        report.step === reportStep &&
        typeof report.handoffDir === 'string' &&
        report.handoffDir.endsWith(`/${feature}/.pipeline/${id}/${reportStep}-${attempt}`),
    )
  }
  if (got.length !== expected.length || !expected.every(matches)) {
    const want = expected.map((id) => `${id} ${reports.get(id).step} #${reports.get(id).attempt}`).join(', ')
    problems.push(`${step} got reports ${JSON.stringify(got)}, not those of ${want}`)
  }
  return problems
}

let failed = false
for (const ticket of dependents) {
  const problems = problemsOf(ticket)
  const read = ticket.dependsOn.filter((id) => reports.has(id)).join(', ')
  if (problems.length === 0) {
    console.log(`✓ ticket ${ticket.id}: read the report of ${read}, from the feature's branch, once it was DONE`)
  } else {
    for (const problem of problems) {
      console.error(`✗ ticket ${ticket.id}: ${problem}`)
    }
    failed = true
  }
}
process.exit(failed ? 1 : 0)
