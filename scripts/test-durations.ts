// Measures a vitest run from its JSON report, against the history of main's runs.
// Usage: node scripts/test-durations.ts check|record --report <vitest.json> --suite <name> --history <csv> [--cap-ms <ms>] [--max-ms <ms>] [--sha <commit>]
//   check   fails when the run is slower than the median of the suite's last runs, scaled to its number of tests,
//           by more than the larger of the margin and the floor, when the run exceeds --max-ms, or when one test exceeds --cap-ms
//   record  appends the run to the history
import { appendFileSync, existsSync, readFileSync, writeFileSync } from 'node:fs'
import { parseArgs } from 'node:util'
import { z } from 'zod'

const HEADER = 'date,sha,suite,wall_ms,sum_ms,tests,slowest_ms,slowest_test'
const BASELINE_RUNS = 20
const MARGIN = 1.35
const FLOOR_MS = 3000

const Report = z.object({
  startTime: z.number(),
  testResults: z.array(
    z.object({
      name: z.string(),
      endTime: z.number(),
      assertionResults: z.array(z.object({ fullName: z.string(), duration: z.number().nullish() })),
    }),
  ),
})
type Report = z.infer<typeof Report>

interface Run {
  suite: string
  wallMs: number
  sumMs: number
  tests: number
  slowestMs: number
  slowestTest: string
}

const { positionals, values } = parseArgs({
  allowPositionals: true,
  options: {
    report: { type: 'string' },
    suite: { type: 'string' },
    history: { type: 'string' },
    'cap-ms': { type: 'string' },
    'max-ms': { type: 'string' },
    sha: { type: 'string', default: 'local' },
  },
})
const [mode] = positionals
if ((mode !== 'check' && mode !== 'record') || !values.report || !values.suite || !values.history) {
  process.stderr.write(
    'Usage: node scripts/test-durations.ts check|record --report <vitest.json> --suite <name> --history <csv> [--cap-ms <ms>] [--max-ms <ms>] [--sha <commit>]\n',
  )
  process.exit(2)
}

const report = Report.parse(JSON.parse(readFileSync(values.report, 'utf8')))
const run = measure(report, values.suite)
process.stdout.write(
  `${run.suite}: ${seconds(run.wallMs)} wall, ${seconds(run.sumMs)} summed over ${run.tests} tests, slowest ${seconds(run.slowestMs)} (${run.slowestTest})\n`,
)

if (mode === 'record') {
  if (!existsSync(values.history)) {
    writeFileSync(values.history, `${HEADER}\n`)
  }
  appendFileSync(values.history, `${row(run, values.sha)}\n`)
} else {
  const failures = [
    ...againstBaseline(run, values.history),
    ...againstMax(run, values['max-ms']),
    ...againstCap(report, values['cap-ms']),
  ]
  for (const failure of failures) {
    process.stderr.write(`✗ ${failure}\n`)
  }
  process.exitCode = failures.length > 0 ? 1 : 0
}

function measure(report: Report, suite: string): Run {
  const tests = report.testResults.flatMap((file) =>
    file.assertionResults.map((test) => ({ name: `${file.name} › ${test.fullName}`, ms: test.duration ?? 0 })),
  )
  const slowest = tests.reduce((max, test) => (test.ms > max.ms ? test : max), { name: '', ms: 0 })
  return {
    suite,
    wallMs: Math.round(Math.max(...report.testResults.map((file) => file.endTime)) - report.startTime),
    sumMs: Math.round(tests.reduce((sum, test) => sum + test.ms, 0)),
    tests: tests.length,
    slowestMs: Math.round(slowest.ms),
    slowestTest: slowest.name.replace(`${process.cwd()}/`, ''),
  }
}

function againstBaseline(current: Run, history: string): string[] {
  const rates = existsSync(history)
    ? readFileSync(history, 'utf8')
        .trim()
        .split('\n')
        .slice(1)
        .map((line) => line.split(','))
        .filter((cells) => cells[2] === current.suite)
        .slice(-BASELINE_RUNS)
        .map((cells) => Number(cells[3]) / Number(cells[5]))
    : []
  if (rates.length === 0) {
    process.stdout.write(`✓ no history of ${current.suite} on main yet\n`)
    return []
  }
  // Warning: the baseline scales with the number of tests, so a change that adds tests is not read as a slowdown.
  const baseline = median(rates) * current.tests
  const limit = Math.max(baseline * MARGIN, baseline + FLOOR_MS)
  const allowed = `the larger of ${Math.round((MARGIN - 1) * 100)}% and ${seconds(FLOOR_MS)}`
  if (current.wallMs > limit) {
    return [
      `${current.suite} took ${seconds(current.wallMs)}, more than ${seconds(limit)}: ${allowed} over the median of main's last ${rates.length} runs, scaled to ${current.tests} tests (${seconds(baseline)})`,
    ]
  }
  process.stdout.write(
    `✓ ${current.suite} within ${seconds(limit)} (${allowed} over the median of main's last ${rates.length} runs, scaled to ${current.tests} tests: ${seconds(baseline)})\n`,
  )
  return []
}

function againstMax(current: Run, maxMs: string | undefined): string[] {
  if (maxMs === undefined) {
    return []
  }
  const max = Number(maxMs)
  return current.wallMs > max
    ? [`${current.suite} took ${seconds(current.wallMs)}, over the hard limit of ${seconds(max)}`]
    : []
}

function againstCap(report: Report, capMs: string | undefined): string[] {
  if (capMs === undefined) {
    return []
  }
  const cap = Number(capMs)
  return report.testResults.flatMap((file) =>
    file.assertionResults
      .filter((test) => (test.duration ?? 0) > cap)
      .map(
        (test) =>
          `${file.name.replace(`${process.cwd()}/`, '')} › ${test.fullName} took ${seconds(test.duration ?? 0)}, over the cap of ${seconds(cap)}`,
      ),
  )
}

function row(current: Run, sha: string): string {
  const name = `"${current.slowestTest.replaceAll('"', '""')}"`
  return [
    new Date().toISOString(),
    sha,
    current.suite,
    current.wallMs,
    current.sumMs,
    current.tests,
    current.slowestMs,
    name,
  ].join(',')
}

function median(numbers: number[]): number {
  const sorted = [...numbers].sort((a, b) => a - b)
  const upper = sorted[Math.floor(sorted.length / 2)] ?? 0
  const lower = sorted[Math.ceil(sorted.length / 2) - 1] ?? 0
  return (lower + upper) / 2
}

function seconds(ms: number): string {
  return `${(ms / 1000).toFixed(2)}s`
}
