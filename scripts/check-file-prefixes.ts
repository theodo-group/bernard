// Fails when three or more files of a folder share the first word of their name: that word names a concept, so it is a folder.
// Usage: node scripts/check-file-prefixes.ts
import { execFileSync } from 'node:child_process'
import { basename, dirname } from 'node:path'

const MIN_FILES = 3
// Layouts a framework or a target tool imposes, and prefixes that name a category rather than a concept.
const EXEMPT = [
  /(^|\/)node_modules\//,
  /^fixtures\//,
  /(^|\/)\.claude\//,
  /(^|\/)\.github\/agents\//,
  /(^|\/)\.pi\//,
  /^core\/agents\//,
  /^packages\/viewer\/src\/routes\//,
  /^scripts\/check-/,
]
const TEST_SUFFIX = /\.(int\.)?(test|spec)$/

const files = execFileSync('git', ['ls-files'], { encoding: 'utf8' })
  .split('\n')
  .filter((file) => file !== '' && !EXEMPT.some((pattern) => pattern.test(file)))
const stemsByPrefix = new Map<string, Set<string>>()
for (const file of files) {
  const stem = basename(file)
    .replace(/\.[^.]+$/, '')
    .replace(TEST_SUFFIX, '')
  const words = stem.split(/[-.]/)
  if (words.length < 2 || words[0] === '') {
    continue
  }
  const key = `${dirname(file)}/${words[0]}`
  stemsByPrefix.set(key, (stemsByPrefix.get(key) ?? new Set()).add(stem))
}
const offenders = [...stemsByPrefix].filter(([, stems]) => stems.size >= MIN_FILES)

if (offenders.length > 0) {
  for (const [key, stems] of offenders) {
    process.stderr.write(`✗ ${key}-*: ${[...stems].sort().join(', ')}\n`)
  }
  process.stderr.write(
    `${MIN_FILES} or more files of a folder share the first word of their name. Move them into a folder named after that word and drop it from their names.\n`,
  )
  process.exitCode = 1
} else {
  process.stdout.write(`✓ no ${MIN_FILES} files of a folder share the first word of their name\n`)
}
