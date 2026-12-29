// Fails when the arrow-return-type override of biome.json excludes a file the base revision did not: the list only shrinks.
// A file moved since the base keeps its entry. A base without the override had no list to grow.
// Usage: node scripts/checks/arrow-baseline.ts [base-ref]   (default: origin/main)
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'

const PLUGIN = './scripts/biome/arrow-return-type.grit'
const base = process.argv[2] ?? 'origin/main'
const before = excludedAt(withMovedPaths(readAt(base)))
const after = excludedAt(readFileSync('biome.json', 'utf8')) ?? []
const growth = before === undefined ? [] : after.filter((entry) => !before.includes(entry))

if (growth.length > 0) {
  for (const entry of growth) {
    process.stderr.write(`✗ ${entry}\n`)
  }
  process.stderr.write(
    `biome.json excludes more files from ${PLUGIN} than ${base} did. Write the arrow as a function declaration instead of growing the list.\n`,
  )
  process.exitCode = 1
} else {
  process.stdout.write(`✓ the arrow-return-type exclusions did not grow since ${base}\n`)
}

function readAt(ref: string): string {
  try {
    execFileSync('git', ['rev-parse', '--verify', '--quiet', `${ref}^{commit}`], { stdio: 'ignore' })
  } catch {
    process.stderr.write(`✗ unknown revision ${ref}: fetch it before comparing biome.json with it\n`)
    process.exit(2)
  }
  return execFileSync('git', ['show', `${ref}:biome.json`], { encoding: 'utf8' })
}

function withMovedPaths(text: string): string {
  const moves = execFileSync('git', ['diff', '--name-status', '-M', '-l0', '--diff-filter=R', base], {
    encoding: 'utf8',
  })
  return moves
    .split('\n')
    .map((line) => line.split('\t'))
    .reduce((moved, [, from, to]) => (from && to ? moved.replaceAll(`"!${from}"`, `"!${to}"`) : moved), text)
}

/** The `!` entries of the override that loads the plugin, or undefined when the config has none. */
function excludedAt(text: string): string[] | undefined {
  const config: { overrides?: { includes?: string[]; plugins?: string[] }[] } = JSON.parse(text)
  const { overrides = [] } = config
  const override = overrides.find(({ plugins = [] }) => plugins.includes(PLUGIN))
  return override?.includes?.filter((entry) => entry.startsWith('!'))
}
