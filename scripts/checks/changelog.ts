// Fails when CHANGELOG.md does not say what the version of package.json changes: bernard sync points each project that
// upgrades to it.
// Usage: node scripts/checks/changelog.ts
import { readFileSync } from 'node:fs'
import { completeSection } from '../changelog.ts'

const { version }: { version: string } = JSON.parse(readFileSync('package.json', 'utf8'))

completeSection(version)
process.stdout.write(`✓ CHANGELOG.md says what ${version} changes\n`)
