#!/usr/bin/env node
// Writes <run>/summary.md from the run's trace and the app's repository: the timeline of every step,
// the decisions taken without a human, the tracker issues created and moved, the environments, and the tickets' branches.
import { execFileSync } from 'node:child_process'
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

const [out, gitDir] = process.argv.slice(2)
if (!out || !gitDir) {
  console.error('usage: report.mjs <run directory> <bare repository>')
  process.exit(2)
}

const events = readFileSync(join(out, 'events.jsonl'), 'utf8')
  .split('\n')
  .filter(Boolean)
  .map((line) => JSON.parse(line))

const at = (event) => new Date(event.at)
const clock = (event) => at(event).toLocaleTimeString('fr-FR')
const minutes = (from, to) => `${((at(to) - at(from)) / 60000).toFixed(1)} min`

const identity = JSON.parse(readFileSync(join(out, 'run.json'), 'utf8'))
const start = { at: identity.startedAt }
const end = events.findLast((e) => e.type === 'run.end')
const starts = new Map()
const rows = []
const totalUsage = { durationMs: 0 }
const usageLabel = (usage = {}) =>
  [
    usage.inputTokens === undefined && usage.outputTokens === undefined
      ? ''
      : `${Math.round(((usage.inputTokens ?? 0) + (usage.outputTokens ?? 0)) / 1000)}k tok`,
    usage.costUsd === undefined ? '' : `$${usage.costUsd.toFixed(2)}`,
    usage.aiCredits === undefined ? '' : `${usage.aiCredits.toFixed(2)} AI credits`,
    usage.cpuMs === undefined ? '' : `${(usage.cpuMs / 1000).toFixed(1)} s CPU`,
    usage.peakMemoryBytes === undefined ? '' : `${Math.round(usage.peakMemoryBytes / 1048576)} MB peak`,
  ]
    .filter(Boolean)
    .join(', ')
for (const event of events) {
  const key = `${event.ticket ?? '-'}:${event.step}:${event.attempt}`
  if (event.type === 'step.start') {
    starts.set(key, event)
  }
  if (event.type !== 'step.end') {
    continue
  }
  const begun = starts.get(key)
  for (const [field, value] of Object.entries(event.usage ?? {})) {
    if (field === 'peakMemoryBytes') {
      totalUsage[field] = Math.max(totalUsage[field] ?? 0, value)
    } else if (typeof value === 'number') {
      totalUsage[field] = (totalUsage[field] ?? 0) + value
    }
  }
  const result = event.error ? `crashed: ${event.error.slice(0, 120)}` : (event.outcome?.result ?? '')
  const why = event.outcome?.failureClass ? `${event.outcome.failureClass}: ${event.outcome.error ?? ''}` : ''
  const log = begun ? `attempts/${begun.attemptId}.log` : ''
  rows.push(
    `| ${begun ? clock(begun) : ''} | ${event.ticket ?? 'feature'} | ${event.step} #${event.attempt} | ${result} | ${why.replaceAll('|', '\\|').replaceAll('\n', ' ').slice(0, 300)} | ${event.usage ? `${(event.usage.durationMs / 60000).toFixed(1)} min` : ''} | ${usageLabel(event.usage)} | ${log} |`,
  )
}

const decisions = events
  .filter((e) => e.type === 'decision')
  .map((e) => `- ${clock(e)} ${e.actor}: ${e.decision.kind} at \`${e.decision.step}\`: ${e.decision.detail}`)
const moves = events
  .filter((e) => e.type === 'tracker')
  .map((e) => `- ${clock(e)} ${e.trackerKey}: ${e.event} → ${e.status}${e.error ? `, failed: ${e.error}` : ''}`)
const created = events
  .filter((e) => e.type === 'tracker.create')
  .map(
    (e) => `- ${clock(e)} ticket ${e.ticket}: ${e.error ? `no issue created: ${e.error}` : `created ${e.trackerKey}`}`,
  )
const environments = events.filter((e) => e.type === 'environment').map((e) => `- ${clock(e)} ${e.where}: ${e.action}`)
const git = (...args) => execFileSync('git', ['--git-dir', gitDir, ...args], { encoding: 'utf8' }).trim()

const summary = `# ${identity.command === 'resume' ? 'Resumed run' : 'Run'} of ${identity.feature}

- Status: **${end?.status ?? 'interrupted'}**${end?.waiting?.length ? `, waiting on: ${end.waiting.join('; ')}` : ''}
- Tickets done: ${end?.done?.join(', ') || 'none'}
- Duration: ${start && end ? minutes(start, end) : '?'}
- Sessions: ${(totalUsage.durationMs / 60000).toFixed(1)} min${usageLabel(totalUsage) ? `, ${usageLabel(totalUsage)}` : ''}

## Steps

| Started | Ticket | Step | Result | Failure | Duration | Usage | Log |
|---|---|---|---|---|---|---|---|
${rows.join('\n')}

## Decided without a human

${decisions.join('\n') || 'None.'}

## Tracker issues moved

${moves.join('\n') || 'None.'}

## Tracker issues created

${created.join('\n') || 'None.'}

## Environments

${environments.join('\n') || 'None.'}

## The tickets' branches

Every ticket lands or reports. A \`storage\` or an \`api\` ticket ends on \`merge\`: it lands, its commits are on the feature's branch, and its own branch is gone. A \`spike\` ticket ends on \`report\`: it lands no code, and its dependents read its report. Every ticket starts from the feature's branch.

\`\`\`
${git('log', '--graph', '--format=%h%d %s', '--branches')}
\`\`\`
`
writeFileSync(join(out, 'summary.md'), summary)
console.log(`✓ summary in ${join(out, 'summary.md')}`)
