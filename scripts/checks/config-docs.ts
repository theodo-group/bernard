// Fails when a field a project writes in its config is in no guide.
// Usage: node scripts/checks/config-docs.ts
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

const TYPES = 'packages/contracts/src'
const FOLDERS = ['docs/overlay', 'docs/recipes']

const guides = [
  'docs/overlay.md',
  ...FOLDERS.flatMap((folder) => readdirSync(folder).map((name) => join(folder, name))),
]
  .map((file) => readFileSync(file, 'utf8'))
  .join('\n')
const fields = readdirSync(TYPES, { encoding: 'utf8', recursive: true })
  .filter((name) => name.endsWith('-input.ts'))
  .flatMap((name) =>
    [...readFileSync(join(TYPES, name), 'utf8').matchAll(/^ {2}(\w+)\??:/gm)].map(([, field = '']) => ({
      name,
      field,
    })),
  )
const undocumented = fields.filter(({ field }) => !new RegExp(`\\b${field}\\b`).test(guides))

if (undocumented.length > 0) {
  for (const { name, field } of undocumented) {
    process.stderr.write(
      `✗ ${TYPES}/${name}: \`${field}\` is in no guide. Add its row to the tables of docs/overlay.md, or of the page of docs/overlay/ that covers it\n`,
    )
  }
  process.exitCode = 1
} else {
  process.stdout.write(`✓ the ${fields.length} fields of the config are in the guides\n`)
}
