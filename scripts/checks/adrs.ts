// Fails when the ADRs are misnumbered, one is still Proposed, one cited does not exist, or one accepted on the base revision changed.
// Usage: node scripts/checks/adrs.ts [base-ref]   (default: origin/main)
import { execFileSync } from 'node:child_process'
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

const FOLDER = 'docs/adr'
const FILE_NAME = /^(\d{4})-[a-z0-9]+(?:-[a-z0-9]+)*\.md$/
const ADRS = 'ADR-\\d{4}(?:, ADR-\\d{4})*(?: and ADR-\\d{4})?'
const DATE = '\\d{4}-\\d{2}-\\d{2}'
// TODO: drop `amended by` once every ADR states its decision alone and the IDRs hold today's rules.
const ACCEPTED = new RegExp(`^Accepted(?:, amended by ${ADRS})? · ${DATE}$`)
const SUPERSEDED = new RegExp(`^Superseded by ${ADRS} · ${DATE}$`)
const PROPOSED = new RegExp(`^Proposed · ${DATE}$`)

const problems: string[] = []
const filesByNumber = new Map<string, string[]>()

for (const file of readdirSync(FOLDER).sort()) {
  const number = FILE_NAME.exec(file)?.[1]
  if (number === undefined) {
    problems.push(`${FOLDER}/${file}: an ADR is named NNNN-<its-title>.md, in kebab-case`)
    continue
  }
  filesByNumber.set(number, [...(filesByNumber.get(number) ?? []), file])
  const [heading = '', , status = ''] = readFileSync(join(FOLDER, file), 'utf8').split('\n')
  if (!heading.startsWith('# ')) {
    problems.push(`${FOLDER}/${file}: line 1 is the title, "# …"`)
  }
  if (PROPOSED.test(status)) {
    problems.push(`${FOLDER}/${file}: still Proposed. A human reads it and switches it to Accepted before it merges`)
  } else if (!(ACCEPTED.test(status) || SUPERSEDED.test(status))) {
    problems.push(
      `${FOLDER}/${file}: line 3 is the status, "Accepted · YYYY-MM-DD" or "Superseded by ADR-NNNN · YYYY-MM-DD", not "${status}"`,
    )
  }
}

for (const [number, files] of filesByNumber) {
  if (files.length > 1) {
    problems.push(`ADR-${number} names ${files.length} files: ${files.join(', ')}. Give the newer one the next number`)
  }
}
const numbers = [...filesByNumber.keys()].sort()
numbers.forEach((number, index) => {
  const expected = Number(numbers[index - 1] ?? 0) + 1
  if (Number(number) !== expected) {
    problems.push(
      `ADR-${String(expected).padStart(4, '0')} is missing before ADR-${number}: the numbers run from 0001 with no gap`,
    )
  }
})

const git = (...args: string[]) =>
  execFileSync('git', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 64 * 1024 * 1024 })
const STATUS_LINE = 2
const decision = (text: string) => text.split('\n').toSpliced(STATUS_LINE, 1).join('\n')

const base = mergeBase(process.argv[2] ?? 'origin/main')
for (const path of git('ls-tree', '--name-only', base, `${FOLDER}/`).split('\n').filter(Boolean)) {
  const before = git('show', `${base}:${path}`)
  if (PROPOSED.test(before.split('\n')[STATUS_LINE] ?? '')) {
    continue
  }
  if (!existsSync(path)) {
    problems.push(`${path}: an accepted ADR is never removed nor renamed. Restore it`)
  } else if (decision(readFileSync(path, 'utf8')) !== decision(before)) {
    problems.push(
      `${path}: an accepted ADR is never edited, but for its status on line 3. Restore it, and write a new ADR that supersedes it`,
    )
  }
}

const cited = execFileSync('git', ['grep', '-I', '-n', '-o', '-E', 'ADR-[0-9]{4}'], {
  encoding: 'utf8',
  maxBuffer: 64 * 1024 * 1024,
})
for (const line of cited.split('\n')) {
  const [file, lineNumber, reference] = line.split(':')
  if (reference !== undefined && !filesByNumber.has(reference.slice('ADR-'.length))) {
    problems.push(`${file}:${lineNumber}: ${reference} is no ADR of ${FOLDER}/`)
  }
}

if (problems.length > 0) {
  for (const problem of problems) {
    process.stderr.write(`✗ ${problem}\n`)
  }
  process.exitCode = 1
} else {
  process.stdout.write(
    `✓ ${numbers.length} ADRs, numbered from 0001 with no gap and no duplicate, none Proposed, every accepted one as it was, and every ADR cited exists\n`,
  )
}

function mergeBase(ref: string): string {
  try {
    return git('merge-base', ref, 'HEAD').trim()
  } catch {
    process.stderr.write(`✗ no history shared with ${ref}: fetch it before comparing with it\n`)
    process.exit(2)
  }
}
