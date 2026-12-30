// The changelog's sections, one per version. Run on its own, it prints a version's, for the notes of its GitHub release.
// Usage: node scripts/changelog.ts <version>
import { readFileSync, writeFileSync } from 'node:fs'
import { fail } from './prompts.ts'

const CHANGELOG = 'CHANGELOG.md'
const PARTS = ['Upgrade', 'Highlights']

export function addSection(version: string): void {
  const text = readFileSync(CHANGELOG, 'utf8')
  if (sectionOf(text, version) !== undefined) {
    return
  }
  const first = text.search(/^## /m)
  const at = first === -1 ? text.length : first
  const section = `## ${version}\n\n${PARTS.map((part) => `### ${part}\n\n`).join('')}`
  writeFileSync(CHANGELOG, `${text.slice(0, at)}${section}${text.slice(at)}`)
}

export function completeSection(version: string): string {
  const section = sectionOf(readFileSync(CHANGELOG, 'utf8'), version)
  if (section === undefined) {
    return fail(`${CHANGELOG} has no section "## ${version}": write it (CONTRIBUTING.md, Release)`)
  }
  const empty = PARTS.filter((part) => !blockUnder(section, `### ${part}`)?.trim())
  if (empty.length > 0) {
    return fail(`${CHANGELOG}: the section ${version} says nothing under ${empty.join(' and ')}`)
  }
  return section.trim()
}

function sectionOf(text: string, version: string): string | undefined {
  return blockUnder(text, `## ${version}`)
}

function blockUnder(text: string, heading: string): string | undefined {
  const lines = text.split('\n')
  const start = lines.indexOf(heading)
  if (start === -1) {
    return undefined
  }
  const level = heading.indexOf(' ')
  const rest = lines.slice(start + 1)
  const end = rest.findIndex((line) => /^#+ /.test(line) && line.indexOf(' ') <= level)
  return rest.slice(0, end === -1 ? undefined : end).join('\n')
}

if (process.argv[1] === import.meta.filename) {
  const version = process.argv[2] ?? fail('Usage: node scripts/changelog.ts <version>')
  process.stdout.write(`${completeSection(version)}\n`)
}
