import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

export interface AvoidedWord {
  word: string
  instead: string[]
}

const FOLDER = 'docs/glossary'

export function avoidedWords(root: string): AvoidedWord[] {
  const instead = new Map<string, string[]>()
  const terms = new Set<string>()
  for (const file of readdirSync(join(root, FOLDER))) {
    let term = ''
    for (const line of readFileSync(join(root, FOLDER, file), 'utf8').split('\n')) {
      term = /^\*\*(.+?)\*\*/.exec(line)?.[1] ?? term
      terms.add(term.toLowerCase())
      const avoided = /^_Avoid_: (.*)$/.exec(line)?.[1] ?? ''
      for (const [, word = '', sense] of avoided.matchAll(/([^,(]+)(\([^)]*\))?(?:,|$)/g)) {
        const key = word.trim().replaceAll('`', '').toLowerCase()
        if (key !== '') {
          instead.set(key, [...(instead.get(key) ?? []), [`_${term}_`, sense].filter(Boolean).join(' ')])
        }
      }
    }
  }
  return [...instead].flatMap(([word, uses]) => (terms.has(word) ? [] : [{ word, instead: uses }]))
}
