// Counts the failed review attempts of the given features in the records under <records>/docs/features: the failed
// attempts whose handoff.json holds at least one blocking or major finding of a reviewer, the attempts the review
// causes of the digest share among them (IDR optimise).
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

const FAILING = ['blocking', 'major']

const [records, ...features] = process.argv.slice(2)
let attempts = 0
for (const feature of features) {
  const pipeline = join(records, 'docs', 'features', feature, '.pipeline')
  if (!existsSync(pipeline)) {
    continue
  }
  for (const owner of readdirSync(pipeline)) {
    const log = join(pipeline, owner, 'log.jsonl')
    if (!existsSync(log)) {
      continue
    }
    for (const text of readFileSync(log, 'utf8').split('\n')) {
      if (text === '') {
        continue
      }
      const line = JSON.parse(text)
      const settled =
        (line.kind === 'result' && line.scopeCheck === undefined) || (line.kind === 'scope' && line.outcome)
      if (!settled || line.outcome.result !== 'failed') {
        continue
      }
      const handoff = join(pipeline, owner, `${line.step}-${line.attempt}`, 'handoff.json')
      const findings = existsSync(handoff) ? (JSON.parse(readFileSync(handoff, 'utf8')).findings ?? []) : []
      if (
        Array.isArray(findings) &&
        findings.some((finding) => typeof finding?.reviewer === 'string' && FAILING.includes(finding.severity))
      ) {
        attempts += 1
      }
    }
  }
}
console.log(attempts)
