// Writes the records of a feature run after a date under <records>/docs/features/<to> (IDR optimise): a copy of the first
// candidate feature with 3 settled attempts of the step or more, one failed, its lines moved to a day after the date.
// No failed attempt of the step fails by the class, unless --recurs: then its first failed attempt does.
// Prints the copied feature and its attempts of the step.
import { cpSync, existsSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { parseArgs } from 'node:util'

const DAY_MS = 86_400_000

const { values, positionals: candidates } = parseArgs({
  options: {
    records: { type: 'string' },
    to: { type: 'string' },
    since: { type: 'string' },
    step: { type: 'string' },
    'failure-class': { type: 'string' },
    recurs: { type: 'boolean', default: false },
  },
  allowPositionals: true,
})
const features = join(values.records, 'docs', 'features')

const settled = (line) =>
  (line.kind === 'result' && line.scopeCheck === undefined) || (line.kind === 'scope' && line.outcome)

function logsOf(feature) {
  const pipeline = join(features, feature, '.pipeline')
  return existsSync(pipeline)
    ? readdirSync(pipeline)
        .map((owner) => join(pipeline, owner, 'log.jsonl'))
        .filter((log) => existsSync(log))
    : []
}

const linesOf = (log) =>
  readFileSync(log, 'utf8')
    .split('\n')
    .filter((text) => text !== '')
    .map((text) => JSON.parse(text))

function attemptsOf(feature) {
  const lines = logsOf(feature).flatMap(linesOf).filter(settled)
  const ofStep = lines.filter((line) => line.step === values.step)
  return { attempts: ofStep.length, failed: ofStep.filter((line) => line.outcome.result === 'failed').length }
}

const from = candidates.find((feature) => {
  const { attempts, failed } = attemptsOf(feature)
  return attempts >= 3 && failed > 0
})
if (from === undefined) {
  console.error(`no feature has 3 attempts of ${values.step} or more, one failed`)
  process.exit(1)
}

const target = join(features, values.to)
rmSync(target, { recursive: true, force: true })
cpSync(join(features, from), target, { recursive: true })
const logs = logsOf(values.to)
const first = Math.min(...logs.flatMap(linesOf).flatMap((line) => (line.at === undefined ? [] : [Date.parse(line.at)])))
const shift = Date.parse(values.since) + DAY_MS - first
let recurs = values.recurs
for (const log of logs) {
  const lines = linesOf(log).map((line) => {
    const moved = line.at === undefined ? line : { ...line, at: new Date(Date.parse(line.at) + shift).toISOString() }
    if (!settled(line) || line.step !== values.step || line.outcome.result !== 'failed') {
      return moved
    }
    const { failureClass, ...outcome } = line.outcome
    if (recurs) {
      recurs = false
      return { ...moved, outcome: { ...outcome, failureClass: values['failure-class'] } }
    }
    return failureClass === values['failure-class'] ? { ...moved, outcome } : moved
  })
  writeFileSync(log, `${lines.map((line) => JSON.stringify(line)).join('\n')}\n`)
}
console.log(`${from} ${attemptsOf(values.to).attempts}`)
