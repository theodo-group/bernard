import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { parseRecordLines } from '../../packages/contracts/src/record/record.ts'

const files = execFileSync('git', ['ls-files', 'docs/features/*/.pipeline/*/log.jsonl'], { encoding: 'utf8' })
  .split('\n')
  .filter((file) => file !== '')

const invalid = files.flatMap((file) => {
  try {
    parseRecordLines(readFileSync(file, 'utf8'), file)
    return []
  } catch (error) {
    return [error instanceof Error ? error.message : String(error)]
  }
})

for (const message of invalid) {
  process.stderr.write(`✗ ${message}\n`)
}
if (invalid.length > 0) {
  process.stderr.write(
    `${invalid.length} of ${files.length} records do not parse: migrate them with the schema change.\n`,
  )
  process.exit(1)
}
process.stdout.write(`✓ ${files.length} records parse\n`)
