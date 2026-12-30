// Fails when a key of the viewer's catalogues is missing from a language, when no source quotes a key, or when a component writes a text instead of reading it from the catalogues.
// Usage: node scripts/checks/viewer-texts.ts
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { read, type Sources, writtenProblems } from './viewer-texts/written.ts'

type Catalogues = Record<string, unknown>

const VIEWER = 'packages/viewer'
const LOCALES = 'src/i18n/locales'
const PLURAL = /^(.+)_(zero|one|two|few|many|other)$/
const VARIABLE = /\{\{\s*([\w.]+)\s*(?:,[^}]*)?\}\}/g
type Entry = { categories: Set<string>; variables: Set<string> }

function flatten(value: unknown, prefix: string): [string, string][] {
  return typeof value === 'object' && value !== null
    ? Object.entries(value).flatMap(([key, child]) => flatten(child, prefix === '' ? key : `${prefix}.${key}`))
    : [[prefix, String(value)]]
}

const entriesOf = (catalogue: unknown) => {
  const entries = new Map<string, Entry>()
  for (const [key, text] of flatten(catalogue, '')) {
    const [, base = key, category] = PLURAL.exec(key) ?? []
    const entry = entries.get(base) ?? { categories: new Set(), variables: new Set() }
    if (category !== undefined) {
      entry.categories.add(category)
    }
    for (const [, variable = ''] of text.matchAll(VARIABLE)) {
      entry.variables.add(variable)
    }
    entries.set(base, entry)
  }
  return entries
}

const catalogueProblems = (catalogues: Catalogues) => {
  const languages = Object.entries(catalogues).map(([language, catalogue]) => ({
    language,
    entries: entriesOf(catalogue),
  }))
  const bases = [...new Set(languages.flatMap(({ entries }) => [...entries.keys()]))].sort()
  const holding = (base: string, has: (entry: Entry) => boolean) =>
    languages
      .filter(({ entries }) => {
        const entry = entries.get(base)
        return entry !== undefined && has(entry)
      })
      .map(({ language }) => `${language}.json`)
      .join(', ')
  return bases.flatMap((base) => {
    const plural = languages.some(({ entries }) => (entries.get(base)?.categories.size ?? 0) > 0)
    return languages.flatMap(({ language, entries }) => {
      const entry = entries.get(base)
      if (entry === undefined) {
        return [`${language}.json: no \`${base}\`, which ${holding(base, () => true)} holds: translate it`]
      }
      const required = plural ? new Intl.PluralRules(language).resolvedOptions().pluralCategories : []
      const lacking = required.filter((category) => !entry.categories.has(category))
      const variables = languages.flatMap(({ entries: other }) => [...(other.get(base)?.variables ?? [])])
      const absent = [...new Set(variables)].filter((variable) => !entry.variables.has(variable))
      return [
        ...(lacking.length > 0
          ? [
              `${language}.json: \`${base}\` has no ${lacking.map((category) => `\`${base}_${category}\``).join(', ')}: Intl.PluralRules names ${required.join(', ')} for ${language}`,
            ]
          : []),
        ...absent.map(
          (variable) =>
            `${language}.json: \`${base}\` has no {{${variable}}}, which ${holding(base, (other) => other.variables.has(variable))} has: write it in each language`,
        ),
      ]
    })
  })
}

const unusedProblems = (catalogues: Catalogues, sources: Sources) => {
  const texts = Object.entries(sources)
    .filter(([path]) => read(path))
    .map(([, text]) => text)
  const bases = new Set(Object.values(catalogues).flatMap((catalogue) => [...entriesOf(catalogue).keys()]))
  return [...bases]
    .filter((base) => !texts.some((text) => ['"', "'", '`'].some((quote) => text.includes(`${quote}${base}${quote}`))))
    .sort()
    .map((base) => `\`${base}\`: no source of src/ quotes it: use it, or remove it from every catalogue`)
}

const viewerTextProblems = (catalogues: Catalogues, sources: Sources) => [
  ...catalogueProblems(catalogues),
  ...unusedProblems(catalogues, sources),
  ...writtenProblems(sources),
]

const readViewer = (root: string) => {
  const locales = join(root, LOCALES)
  const catalogues: Catalogues = Object.fromEntries(
    readdirSync(locales)
      .filter((name) => name.endsWith('.json'))
      .map((name) => [name.replace(/\.json$/, ''), JSON.parse(readFileSync(join(locales, name), 'utf8'))]),
  )
  const sources: Sources = Object.fromEntries(
    readdirSync(join(root, 'src'), { encoding: 'utf8', recursive: true })
      .map((name) => `src/${name}`)
      .filter(read)
      .map((path) => [path, readFileSync(join(root, path), 'utf8')]),
  )
  return { catalogues, sources }
}

if (import.meta.main) {
  const { catalogues, sources } = readViewer(VIEWER)
  const problems = viewerTextProblems(catalogues, sources)
  if (problems.length > 0) {
    process.stderr.write(problems.map((problem) => `✗ ${problem}\n`).join(''))
    process.exitCode = 1
  } else {
    process.stdout.write(
      `✓ the ${Object.keys(catalogues).length} catalogues hold the same keys, src/ quotes each one, and its components write no text\n`,
    )
  }
}
