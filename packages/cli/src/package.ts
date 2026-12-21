import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import type { BuildInputs } from '@bernard/viewer/build-inputs'

// bernard runs from this repo's source, where this module is a .ts file three levels below the root, or from the
// package, where tsdown bundles it into dist/.
const fromSource = import.meta.url.endsWith('.ts')
const ROOT = fileURLToPath(new URL(fromSource ? '../../../' : '../', import.meta.url))

/** The package's version, which the core and the CLI share (ADR-0011). */
export const FACTORY_VERSION: string = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8')).version

export const CORE_DIR = join(ROOT, 'core')

/** The forges `bernard init` has a starter overlay for, each setting its `adapters.forge` (ADR-0027). */
export const FORGES = ['github', 'gitlab', 'azure-devops'] as const
export type Forge = (typeof FORGES)[number]

const starterRoot = (forge: Forge): string => join(ROOT, 'fixtures/starters', forge)

/** The minimal overlay a project on this forge starts from, which CI keeps valid against the core. */
export const starterDir = (forge: Forge): string => join(starterRoot(forge), '.factory')

export interface MaintenanceJob {
  starter: string
  path: string
  forgeSecret: string
}

const MAINTENANCE_JOBS: Partial<Record<Forge, Omit<MaintenanceJob, 'starter'>>> = {
  github: { path: '.github/workflows/maintenance.yml', forgeSecret: 'BERNARD_GH_TOKEN' },
}

export function maintenanceJob(forge: Forge): MaintenanceJob | undefined {
  const job = MAINTENANCE_JOBS[forge]
  return job && { ...job, starter: join(starterRoot(forge), job.path) }
}

/** The module a project's config imports as `@theodo/bernard/config`. */
export const CONFIG_MODULE_FILE = join(ROOT, fromSource ? 'packages/contracts/src/config.ts' : 'dist/config.mjs')

/** The module a project's config imports as `@theodo/bernard/prompts`: the core's prompts, slots and reviewers. */
export const PROMPTS_MODULE_FILE = join(ROOT, fromSource ? 'packages/contracts/src/core/core.ts' : 'dist/prompts.mjs')

/** The run viewer `bernard view` serves, which `pnpm build` builds into dist/ and the package ships (ADR-0035). */
export const VIEWER_DIR = join(ROOT, 'dist/viewer')

export type ViewerBuild = { from: 'package' } | { from: 'source'; inputs: BuildInputs }

export const VIEWER_BUILD: ViewerBuild = fromSource
  ? { from: 'source', inputs: { root: ROOT, file: join(ROOT, 'dist/viewer-inputs.json') } }
  : { from: 'package' }

/** The documentation site `bernard view` serves under /docs/, which `pnpm build` builds into dist/ (ADR-0037). */
export const DOCS_DIR = join(ROOT, 'dist/docs')
