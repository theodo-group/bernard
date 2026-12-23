import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { CORE_SLOT_DESCRIPTIONS } from '#contracts/core/slots/descriptions.ts'
import { coreSlots } from '#contracts/core/slots.ts'
import { slotViews } from '#contracts/prompt/slots.ts'

const TYPES = join(import.meta.dirname, '../src/core/slots/descriptions.ts')
const DOCS = join(import.meta.dirname, '../../../docs/overlay/prompts.md')

const ctx = {
  harness: { name: 'claude-code', skillsDir: '.claude/skills', subagentTool: 'Agent', contextFile: 'CLAUDE.md' },
  forge: {},
  project: { name: 'Acme', language: 'English' },
  paths: { features: 'docs/features', scratch: 'tmp/factory' },
}

const paths = slotViews(coreSlots, { values: {}, ctx }).map(({ path }) => path)

describe('the descriptions of the core slots', () => {
  it('are what an editor shows on each slot', () => {
    const shown = [...readFileSync(TYPES, 'utf8').matchAll(/^ *\/\*\* (.*) \*\/$/gm)].map(([, text]) => text)
    expect(shown).toEqual(Object.values(CORE_SLOT_DESCRIPTIONS))
    expect(paths.toSorted()).toEqual(Object.keys(CORE_SLOT_DESCRIPTIONS).toSorted())
  })

  it('are the ones the guide gives, a row per slot', () => {
    const rows = [...readFileSync(DOCS, 'utf8').matchAll(/^\| `([\w.-]+)` \| (.*?) \| .* \|$/gm)].filter(
      ([, path = '']) => paths.includes(path),
    )
    expect(Object.fromEntries(rows.map(([, path, text]) => [path, text]))).toEqual(CORE_SLOT_DESCRIPTIONS)
  })
})
