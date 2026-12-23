// Fails when a production TypeScript file added or changed since the base revision has more than MAX_LINES lines: a file that size holds several concepts.
// Usage: node scripts/checks/layout/file-size.ts [base-ref]   (default: origin/main)
import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'

const MAX_LINES = 300
const EXEMPT = [/\.gen\.ts$/, /\.test\.tsx?$/, /(^|\/)test\//]

const base = process.argv[2] ?? 'origin/main'
const touched = git(['diff', '--name-only', '--diff-filter=AMR', base, '--', '*.ts', '*.tsx'])
  .split('\n')
  .filter((file) => file !== '' && existsSync(file) && !EXEMPT.some((pattern) => pattern.test(file)))
const oversized = touched
  .map((file) => ({ file, lines: lineCount(readFileSync(file, 'utf8')) }))
  .filter(({ lines }) => lines > MAX_LINES)

if (oversized.length > 0) {
  for (const { file, lines } of oversized) {
    process.stderr.write(`✗ ${file}: ${lines} lines\n`)
  }
  process.stderr.write(
    `A file touched since ${base} has more than ${MAX_LINES} lines. Split it by concept, moving each function to the file of what it acts on.\n`,
  )
  process.exitCode = 1
} else {
  process.stdout.write(
    `✓ the ${touched.length} production TypeScript files touched since ${base} have at most ${MAX_LINES} lines\n`,
  )
}

function git(args: string[]): string {
  try {
    return execFileSync('git', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] })
  } catch {
    process.stderr.write(`✗ unknown revision ${base}: fetch it before comparing with it\n`)
    process.exit(2)
  }
}

function lineCount(text: string): number {
  return text.endsWith('\n') ? text.split('\n').length - 1 : text.split('\n').length
}
