// Fails when knip.json ignores something the base revision did not: the baseline only shrinks (IDR packaging-and-process).
// A file moved since the base keeps its entry.
// Usage: node scripts/checks/knip-baseline.ts [base-ref]   (default: origin/main)
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'

const base = process.argv[2] ?? 'origin/main'
const before = parseJson(withMovedPaths(readAt(base)))
const after = parseJson(readFileSync('knip.json', 'utf8'))
const growth = addedIgnores({ before, after }, 'knip.json')

if (growth.length > 0) {
  for (const entry of growth) {
    process.stderr.write(`✗ ${entry}\n`)
  }
  process.stderr.write(
    `knip.json ignores more than ${base} did. Give the code a production consumer or delete it, instead of growing the baseline (ADR-0013).\n`,
  )
  process.exitCode = 1
} else {
  process.stdout.write(`✓ knip baseline did not grow since ${base}\n`)
}

function readAt(ref: string): string | undefined {
  try {
    execFileSync('git', ['rev-parse', '--verify', '--quiet', `${ref}^{commit}`], { stdio: 'ignore' })
  } catch {
    process.stderr.write(`✗ unknown revision ${ref}: fetch it before comparing knip.json with it\n`)
    process.exit(2)
  }
  // A base without knip.json had no baseline at all.
  try {
    return execFileSync('git', ['show', `${ref}:knip.json`], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] })
  } catch {
    return undefined
  }
}

function withMovedPaths(text: string | undefined): string | undefined {
  const moves = execFileSync('git', ['diff', '--name-status', '-M', '-l0', '--diff-filter=R', base], {
    encoding: 'utf8',
  })
  return moves
    .split('\n')
    .map((line) => line.split('\t'))
    .reduce((moved, [, from, to]) => (from && to ? moved?.replaceAll(`"${from}"`, `"${to}"`) : moved), text)
}

function parseJson(text: string | undefined): unknown {
  return text === undefined ? {} : JSON.parse(text)
}

/** Walks the config and reports what any `ignore*` setting gained compared to the base. */
type Versions = { before: unknown; after: unknown }

function addedIgnores({ before, after }: Versions, path: string): string[] {
  if (!isRecord(after)) {
    return []
  }
  const old = isRecord(before) ? before : {}
  return Object.entries(after).flatMap(([key, value]) =>
    key.startsWith('ignore')
      ? added({ before: old[key], after: value }, `${path} › ${key}`)
      : addedIgnores({ before: old[key], after: value }, `${path} › ${key}`),
  )
}

function added({ before, after }: Versions, path: string): string[] {
  if (Array.isArray(after)) {
    const old = Array.isArray(before) ? before.map((entry) => JSON.stringify(entry)) : []
    return after
      .filter((entry) => !old.includes(JSON.stringify(entry)))
      .map((entry) => `${path}: ${JSON.stringify(entry)}`)
  }
  if (isRecord(after)) {
    const old = isRecord(before) ? before : {}
    return Object.entries(after).flatMap(([key, value]) =>
      added({ before: old[key], after: value }, `${path} › ${key}`),
    )
  }
  return JSON.stringify(before) === JSON.stringify(after) ? [] : [`${path}: ${JSON.stringify(after)}`]
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}
