#!/usr/bin/env node
// Checks the replay's records for the model of each agent step: every `result` line of a step that ran an AI session,
// on `bernard/records` of the app's remote, carries the model its session reported. Prints each step's models and
// tier, then the digest's profile of those steps when the feature is among its features. Exits 1 when an agent step's
// `result` line has no model, when no such line is found, or when the digest lists an agent step with no model.
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

const [out, gitDir, checkout] = process.argv.slice(2)
if (!out || !gitDir || !checkout) {
  console.error('usage: models.mjs <run directory> <remote git dir> <app checkout>')
  process.exit(2)
}

const RECORDS = 'bernard/records'
const jsonLines = (text) =>
  text
    .split('\n')
    .filter(Boolean)
    .map((line) => JSON.parse(line))

const { feature } = JSON.parse(readFileSync(join(out, 'run.json'), 'utf8'))
const agentSteps = new Map()
for (const event of jsonLines(readFileSync(join(out, 'events.jsonl'), 'utf8'))) {
  if (event.type === 'step.start' && event.request?.handoff !== undefined) {
    agentSteps.set(`${event.ticket ?? 'feature'}:${event.step}`, event.tier)
  }
}

const git = (...args) => execFileSync('git', ['--git-dir', gitDir, ...args], { encoding: 'utf8' })
const logPath = new RegExp(`(^|/)${feature}/\\.pipeline/([^/]+)/log\\.jsonl$`)
const models = new Map()
const failures = []
for (const path of git('ls-tree', '-r', '--name-only', RECORDS).split('\n')) {
  const record = path.match(logPath)?.[2]
  if (record === undefined) {
    continue
  }
  for (const line of jsonLines(git('show', `${RECORDS}:${path}`))) {
    const key = `${record}:${line.step}`
    if (line.kind !== 'result' || !agentSteps.has(key)) {
      continue
    }
    if (line.model === undefined) {
      failures.push(`${record}: ${line.step} #${line.attempt} has a result line with no model`)
    }
    models.set(key, [...(models.get(key) ?? []), line.model].filter(Boolean))
  }
}

if (models.size === 0) {
  console.error(`✗ no result line of an agent step on ${RECORDS} for ${feature}`)
  process.exit(1)
}
for (const [key, names] of models) {
  const tier = agentSteps.get(key)
  console.log(`  ${key}: models ${[...new Set(names)].join(', ') || '-'}, tier ${tier ?? '-'}`)
}

const digest = JSON.parse(
  execFileSync(join(checkout, '.factory', 'node_modules', '.bin', 'bernard'), ['optimise', 'digest', '-C', checkout], {
    encoding: 'utf8',
  }),
)
if (digest.features.includes(feature)) {
  const steps = new Set([...agentSteps.keys()].map((key) => key.slice(key.indexOf(':') + 1)))
  for (const profile of digest.steps.filter((step) => steps.has(step.step))) {
    console.log(
      `  digest ${profile.step}: models ${profile.models.join(', ') || '-'}, tiers ${profile.tiers.join(', ') || '-'}, ${profile.withoutModel} without model`,
    )
    if (profile.models.length === 0) {
      failures.push(`the digest lists no model for ${profile.step}`)
    }
  }
} else {
  console.log(`  the digest leaves ${feature} out: it profiles the features merged and not yet analysed`)
}

for (const failure of failures) {
  console.error(`✗ ${failure}`)
}
if (failures.length > 0) {
  process.exit(1)
}
console.log('✓ every result line of an agent step carries a model')
