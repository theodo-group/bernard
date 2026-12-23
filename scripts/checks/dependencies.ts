// Fails when a third-party package the CLI bundles from is not declared in the three places it needs.
// Usage: node scripts/checks/dependencies.ts
import { readdirSync, readFileSync } from 'node:fs'
import { parse } from 'yaml'
import tsdown from '../../tsdown.config.ts'

interface Manifest {
  dependencies?: Record<string, string>
}

const manifest = (file: string): Manifest => JSON.parse(readFileSync(file, 'utf8'))
const catalog = Object.keys(parse(readFileSync('pnpm-workspace.yaml', 'utf8')).catalog)
const root = Object.keys(manifest('package.json').dependencies ?? {})
const neverBundle = [tsdown].flat().flatMap((config) => config.deps?.neverBundle ?? [])
const imported = readdirSync('packages')
  .filter((name) => name !== 'docs')
  .flatMap((name) => Object.entries(manifest(`packages/${name}/package.json`).dependencies ?? {}))
  .flatMap(([name, version]) => (version.startsWith('workspace:') ? [] : [name]))

const places = {
  'the catalog of pnpm-workspace.yaml': catalog,
  'the `dependencies` of the root package.json': root,
  '`neverBundle` in tsdown.config.ts': neverBundle,
}
const names = [...new Set([...imported, ...root])].sort()
const problems = names.flatMap((name) =>
  Object.entries(places).flatMap(([place, declared]) =>
    declared.includes(name) ? [] : [`${name} is missing from ${place}`],
  ),
)

if (problems.length > 0) {
  process.stderr.write(problems.map((problem) => `✗ ${problem}\n`).join(''))
  process.exitCode = 1
} else {
  process.stdout.write(
    `✓ the ${names.length} packages the CLI imports are in the catalog, the root's dependencies and neverBundle\n`,
  )
}
