// Fails when a file added to a folder, or moved into it, since the base revision leaves that folder with more than MAX_FILES files: a folder that size holds several categories with no name.
// Usage: node scripts/checks/layout/folder-size.ts [base-ref]   (default: origin/main)
import { execFileSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { dirname } from 'node:path'

const MAX_FILES = 12
// Numbered logs, the IDRs, one per subject, and layouts a framework or a target tool imposes.
const EXEMPT = [
  /^[^/]+$/,
  /^docs\/(adr|features|idr)\//,
  /^docs\/assets\//,
  /^fixtures\//,
  /(^|\/)\.claude\//,
  /(^|\/)\.github\//,
  /(^|\/)\.pi\//,
  /^core\/agents\//,
  /^packages\/viewer\/src\/routes\//,
]

const base = mergeBase(process.argv[2] ?? 'origin/main')
const files = new Set(
  lines(git('ls-files', '--cached', '--others', '--exclude-standard')).filter((file) => existsSync(file)),
)
const isCounted = (file: string) =>
  files.has(file) && !EXEMPT.some((pattern) => pattern.test(file)) && !isBesideItsSource(file)
const filesByFolder = Map.groupBy([...files].filter(isCounted), dirname)
const grown = new Set([...enteredSince(base), ...untracked()].filter(isCounted).map(dirname))
const oversized = [...filesByFolder].filter(([folder, inside]) => grown.has(folder) && inside.length > MAX_FILES)

if (oversized.length > 0) {
  for (const [folder, inside] of oversized) {
    process.stderr.write(`✗ ${folder}/: ${inside.length} files\n`)
  }
  process.stderr.write(
    `A folder that got a new file since ${base.slice(0, 8)} has more than ${MAX_FILES} files, not counting its subfolders and the unit tests beside their source. Sort its files into subfolders, each named after what its files have in common, until ${MAX_FILES} or fewer are left. Files of one category that do the same thing are duplicates: merge them.\n`,
  )
  process.exitCode = 1
} else {
  process.stdout.write(`✓ the ${grown.size} folders that got a new file have at most ${MAX_FILES} files\n`)
}

/** The files added since `ref`, and those moved from another folder: a rename in place adds nothing to its folder. */
function enteredSince(ref: string): string[] {
  return lines(git('diff', '--name-status', '-M', '-l0', '--diff-filter=AR', ref)).flatMap((line) => {
    const [, from = '', to] = line.split('\t')
    if (to === undefined) {
      return [from]
    }
    return dirname(from) === dirname(to) ? [] : [to]
  })
}

function untracked(): string[] {
  return lines(git('ls-files', '--others', '--exclude-standard'))
}

function isBesideItsSource(file: string): boolean {
  const stem = /^(.*)\.test\.tsx?$/.exec(file)?.[1]
  return stem !== undefined && (files.has(`${stem}.ts`) || files.has(`${stem}.tsx`))
}

function mergeBase(ref: string): string {
  try {
    return git('merge-base', ref, 'HEAD').trim()
  } catch {
    process.stderr.write(`✗ no history shared with ${ref}: fetch it before comparing with it\n`)
    process.exit(2)
  }
}

function git(...args: string[]): string {
  return execFileSync('git', args, {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
    maxBuffer: 64 * 1024 * 1024,
  })
}

function lines(text: string): string[] {
  return text.split('\n').filter((line) => line !== '')
}
