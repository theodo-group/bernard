// Fails when a key of the viewer's catalogues is missing from a language, when no source quotes a key, when a file of a catalogue is too long or repeats an area, when a text has a straight apostrophe, or when a component writes a text instead of reading it from the catalogues.
// Usage: node scripts/checks/viewer-texts.ts
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { read, type Sources, writtenProblems } from './viewer-texts/written.ts'

type Catalogues = Record<string, unknown>
type CatalogueFile = { language: string; name: string; lines: number; areas: Record<string, unknown> }

const VIEWER = 'packages/viewer'
const LOCALES = 'src/i18n/locales'
const MAX_LINES = 300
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
      .map(({ language }) => language)
      .join(', ')
  return bases.flatMap((base) => {
    const plural = languages.some(({ entries }) => (entries.get(base)?.categories.size ?? 0) > 0)
    return languages.flatMap(({ language, entries }) => {
      const entry = entries.get(base)
      if (entry === undefined) {
        return [`${language}: no \`${base}\`, which ${holding(base, () => true)} holds: translate it`]
      }
      const required = plural ? new Intl.PluralRules(language).resolvedOptions().pluralCategories : []
      const lacking = required.filter((category) => !entry.categories.has(category))
      const variables = languages.flatMap(({ entries: other }) => [...(other.get(base)?.variables ?? [])])
      const absent = [...new Set(variables)].filter((variable) => !entry.variables.has(variable))
      return [
        ...(lacking.length > 0
          ? [
              `${language}: \`${base}\` has no ${lacking.map((category) => `\`${base}_${category}\``).join(', ')}: Intl.PluralRules names ${required.join(', ')} for ${language}`,
            ]
          : []),
        ...absent.map(
          (variable) =>
            `${language}: \`${base}\` has no {{${variable}}}, which ${holding(base, (other) => other.variables.has(variable))} has: write it in each language`,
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

const fileProblems = (files: CatalogueFile[]) =>
  files.flatMap(({ language, name, lines, areas }, index) => [
    ...(lines > MAX_LINES
      ? [`${language}/${name}: ${lines} lines, more than ${MAX_LINES}: split it by area, in every language`]
      : []),
    ...files
      .slice(0, index)
      .filter((other) => other.language === language)
      .flatMap((other) =>
        Object.keys(areas)
          .filter((area) => area in other.areas)
          .map(
            (area) => `${language}/${name}: \`${area}\` is in ${language}/${other.name} too: keep an area in one file`,
          ),
      ),
  ])

const apostropheProblems = (catalogues: Catalogues) =>
  Object.entries(catalogues).flatMap(([language, catalogue]) =>
    flatten(catalogue, '')
      .filter(([, text]) => text.includes("'"))
      .map(([key]) => `${language}: \`${key}\` has a straight apostrophe: write ’`),
  )

const viewerTextProblems = ({ files, catalogues, sources }: ReturnType<typeof readViewer>) => [
  ...fileProblems(files),
  ...catalogueProblems(catalogues),
  ...apostropheProblems(catalogues),
  ...unusedProblems(catalogues, sources),
  ...writtenProblems(sources),
]

const readViewer = (root: string) => {
  const locales = join(root, LOCALES)
  const files: CatalogueFile[] = readdirSync(locales, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .flatMap(({ name: language }) =>
      readdirSync(join(locales, language))
        .filter((name) => name.endsWith('.json'))
        .sort()
        .map((name) => {
          const text = readFileSync(join(locales, language, name), 'utf8')
          return { language, name, lines: text.trimEnd().split('\n').length, areas: JSON.parse(text) }
        }),
    )
  const catalogues: Catalogues = Object.fromEntries(
    [...Map.groupBy(files, ({ language }) => language)].map(([language, own]) => [
      language,
      Object.assign({}, ...own.map(({ areas }) => areas)),
    ]),
  )
  const sources: Sources = Object.fromEntries(
    readdirSync(join(root, 'src'), { encoding: 'utf8', recursive: true })
      .map((name) => `src/${name}`)
      .filter(read)
      .map((path) => [path, readFileSync(join(root, path), 'utf8')]),
  )
  return { files, catalogues, sources }
}

if (import.meta.main) {
  const viewer = readViewer(VIEWER)
  const problems = viewerTextProblems(viewer)
  if (problems.length > 0) {
    process.stderr.write(problems.map((problem) => `✗ ${problem}\n`).join(''))
    process.exitCode = 1
  } else {
    process.stdout.write(
      `✓ the ${Object.keys(viewer.catalogues).length} catalogues hold the same keys, src/ quotes each one, and its components write no text\n`,
    )
  }
}
