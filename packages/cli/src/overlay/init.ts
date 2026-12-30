import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmdirSync, rmSync, writeFileSync } from 'node:fs'
import { basename, dirname, join, resolve } from 'node:path'
import type { HarnessName } from '@bernard/contracts/config'
import { parseJson } from '@bernard/contracts/json'
import { z } from 'zod'
import { ConfigError, loadConfig } from '#cli/config.ts'
import { type Forge, maintenanceJob, starterDir } from '#cli/package.ts'
import { LOCK_FILE } from './factory-lock.ts'
import { README_FILE } from './readme.ts'

const GENERATED = [LOCK_FILE, README_FILE]

export interface InitOptions {
  /** The project root, where `.factory/` is written. */
  cwd: string
  harness: HarnessName
  /** The forge whose starter overlay is written: where the pull requests open and the checks run. */
  forge: Forge
  /** The project's name, as the core prompts write it. */
  name: string
}

export interface InitReport {
  /** What init added to `.gitignore`: the scratch folder and `.factory/node_modules/`, unless they were ignored already. */
  ignored: string[]
  maintenance:
    | { state: 'written'; path: string; secrets: string[] }
    | { state: 'kept'; path: string }
    | { state: 'none' }
}

/**
 * Writes the forge's starter overlay into a project that has none, with the project's harness and name, makes
 * `.factory/package.json` an ES module, as the config is written, and adds the scratch folder and the factory's install
 * to its `.gitignore`. On GitHub, it also writes the workflow that runs the `maintenance` pipeline every day, unless the
 * project has a file of that name or its harness has no driver. `.factory/` may already hold the factory's install,
 * which `.factory/package.json` pins (IDR packaging-and-process). It does not sync: the project fills the slots of its config first.
 */
export async function init({ cwd, harness, forge, name }: InitOptions): Promise<InitReport> {
  const root = resolve(cwd)
  const factoryDir = join(root, '.factory')
  const starterFrom = starterDir(forge)
  const starter = readdirSync(starterFrom).filter((entry) => !GENERATED.includes(entry))
  const taken = starter.filter((entry) => existsSync(join(factoryDir, entry)))
  if (taken.length > 0) {
    throw new ConfigError(`${factoryDir} already holds ${taken.join(', ')}: bernard init only starts an overlay`)
  }

  cpSync(starterFrom, factoryDir, { recursive: true, filter: (path) => !GENERATED.includes(basename(path)) })
  const configFile = join(factoryDir, 'factory.config.ts')
  let config: Awaited<ReturnType<typeof loadConfig>>
  try {
    writeFileSync(configFile, withProject(readFileSync(configFile, 'utf8'), { harness, name }))
    config = await loadConfig(factoryDir)
  } catch (error) {
    // The project had no overlay: leave it without one rather than with a broken one, and its install untouched.
    for (const entry of starter) {
      rmSync(join(factoryDir, entry), { recursive: true, force: true })
    }
    if (readdirSync(factoryDir).length === 0) {
      rmdirSync(factoryDir)
    }
    throw error
  }
  asModule(join(factoryDir, 'package.json'))
  return {
    ignored: ignoreWorkingFiles(root, config.paths.scratch),
    maintenance: scheduleMaintenance(root, { harness, forge }),
  }
}

function scheduleMaintenance(
  root: string,
  { harness, forge }: Pick<InitOptions, 'harness' | 'forge'>,
): InitReport['maintenance'] {
  const job = maintenanceJob(forge)
  if (job === undefined || harness === 'pi') {
    return { state: 'none' }
  }
  const { path, starter, forgeSecret } = job
  const file = join(root, path)
  if (existsSync(file)) {
    return { state: 'kept', path }
  }
  mkdirSync(dirname(file), { recursive: true })
  writeFileSync(file, onHarness(readFileSync(starter, 'utf8'), harness))
  return { state: 'written', path, secrets: [forgeSecret, JOB_HARNESSES[harness].secrets.join(' or ')] }
}

type DrivenHarness = Exclude<HarnessName, 'pi'>

const JOB_HARNESSES: Record<DrivenHarness, { npmPackage: string; secrets: [string, ...string[]] }> = {
  'claude-code': { npmPackage: '@anthropic-ai/claude-code', secrets: ['CLAUDE_CODE_OAUTH_TOKEN', 'ANTHROPIC_API_KEY'] },
  copilot: { npmPackage: '@github/copilot', secrets: ['COPILOT_GITHUB_TOKEN'] },
}

function onHarness(job: string, harness: DrivenHarness): string {
  if (harness === 'claude-code') {
    return job
  }
  const {
    npmPackage,
    secrets: [first, ...others],
  } = JOB_HARNESSES['claude-code']
  const target = JOB_HARNESSES[harness]
  return job
    .split('\n')
    .filter((line) => !others.some((name) => line.includes(name)))
    .join('\n')
    .replaceAll(npmPackage, target.npmPackage)
    .replaceAll(first, target.secrets[0])
}

function ignoreWorkingFiles(root: string, scratch: string): string[] {
  const gitignore = join(root, '.gitignore')
  const current = existsSync(gitignore) ? readFileSync(gitignore, 'utf8') : ''
  const lines = current.split('\n').map((line) => line.trim())
  const ignored = [scratch.replace(/^\/|\/$/g, ''), '.factory/node_modules']
    .filter((path) => ![path, `${path}/`, `/${path}`, `/${path}/`].some((form) => lines.includes(form)))
    .map((path) => `/${path}/`)
  if (ignored.length === 0) {
    return ignored
  }
  const separator = current === '' || current.endsWith('\n') ? '' : '\n'
  writeFileSync(gitignore, `${current}${separator}${ignored.map((entry) => `${entry}\n`).join('')}`)
  return ignored
}

/** Sets `"type": "module"` in the package.json, which it writes when there is none, keeping the rest. */
function asModule(packageFile: string): void {
  const manifest = existsSync(packageFile)
    ? parseJson(z.looseObject({ type: z.unknown() }).partial(), {
        text: readFileSync(packageFile, 'utf8'),
        file: packageFile,
      })
    : {}
  if (manifest.type === 'module') {
    return
  }
  writeFileSync(packageFile, `${JSON.stringify({ ...manifest, type: 'module' }, null, 2)}\n`)
}

const STARTER_MODELS: Partial<Record<HarnessName, string>> = {
  pi: "models: { pi: { fast: 'anthropic/claude-haiku-5-5', balanced: 'anthropic/claude-sonnet-5-5', deep: 'anthropic/claude-opus-5-5' } }",
  copilot: "models: { copilot: { fast: 'claude-haiku-5.5', balanced: 'claude-sonnet-5.5', deep: 'claude-opus-5.5' } }",
}

/** The starter's config, for this project: its harness and name replace the starter's own. */
function withProject(config: string, { harness, name }: { harness: HarnessName; name: string }): string {
  const replace = (text: string, { from, to }: { from: string; to: string }) => {
    if (!text.includes(from)) {
      throw new Error(`the starter's factory.config.ts no longer holds ${from}`)
    }
    return text.replace(from, to)
  }
  const literal = `'${name.replace(/[\\']/g, '\\$&').replaceAll('\n', '\\n').replaceAll('\r', '\\r')}'`
  const models = STARTER_MODELS[harness]
  return replace(
    replace(config, {
      from: "harness: 'claude-code'",
      to: `harness: '${harness}'${models === undefined ? '' : `,\n  ${models}`}`,
    }),
    { from: "name: 'Starter'", to: `name: ${literal}` },
  )
}
