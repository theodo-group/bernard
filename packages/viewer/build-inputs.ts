import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, isAbsolute, join, relative } from 'node:path'
import { parseJson } from '@bernard/contracts/json'
import { z } from 'zod'

const BuildInputsSchema = z.record(z.string(), z.string())

export type BuildInputs = { root: string; file: string }

const hashOf = (file: string) => createHash('sha256').update(readFileSync(file)).digest('hex')

// Warning: Tailwind inlines the stylesheets a stylesheet imports, so the build never sees them as modules: their
// relative imports are followed here.
const withStylesheetImports = (file: string): string[] =>
  file.endsWith('.css')
    ? [
        file,
        ...[...readFileSync(file, 'utf8').matchAll(/@import\s+["'](\.{1,2}\/[^"']+)["']/g)].flatMap(([, path]) =>
          withStylesheetImports(join(dirname(file), path ?? '')),
        ),
      ]
    : [file]

function inputsOf(moduleIds: Iterable<string>, root: string): Record<string, string> {
  const files = new Set(
    [...moduleIds]
      .map((id) => id.split('?')[0] ?? id)
      .filter((file) => isAbsolute(file) && !file.includes('/node_modules/') && existsSync(file))
      .flatMap(withStylesheetImports)
      .map((file) => relative(root, file))
      .filter((file) => !file.startsWith('..')),
  )
  return Object.fromEntries([...files].sort().map((file) => [file, hashOf(join(root, file))]))
}

/** @public Read by the viewer's build, in vite.config.ts. */
export function recordBuildInputs({ root, file }: BuildInputs) {
  return {
    name: 'record-build-inputs',
    apply: 'build' as const,
    writeBundle(this: { getModuleIds: () => Iterable<string> }) {
      mkdirSync(dirname(file), { recursive: true })
      writeFileSync(file, `${JSON.stringify(inputsOf(this.getModuleIds(), root), null, 2)}\n`)
    },
  }
}

export function changedSinceBuild({ root, file }: BuildInputs): string | undefined {
  const inputs = parseJson(BuildInputsSchema, { text: readFileSync(file, 'utf8'), file })
  return Object.entries(inputs).find(
    ([input, hash]) => !existsSync(join(root, input)) || hashOf(join(root, input)) !== hash,
  )?.[0]
}
