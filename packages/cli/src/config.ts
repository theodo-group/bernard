import { accessSync, constants, existsSync } from 'node:fs'
import { join } from 'node:path'
import * as configModule from '@bernard/contracts/config'
import { type FactoryConfig, factoryConfigSchema } from '@bernard/contracts/config'
import { LOCAL_CONFIG_KEYS } from '@bernard/contracts/config/local-config'
import * as promptsModule from '@bernard/contracts/core/core'
import { type EnvSpec, readEnv } from '@bernard/contracts/env'
import { HARNESSES_READING, HarnessName } from '@bernard/contracts/harness'
import { isCommand } from '@bernard/contracts/step/step'
import { thrownMessage } from '@bernard/contracts/thrown-message'
import { RenderError, renderSkills } from '@bernard/render/render'
import { createJiti, type Jiti } from 'jiti'
import { z } from 'zod'
import { promptContext } from './overlay/prompts.ts'
import { RENDERED_FOLDERS } from './overlay/targets.ts'

export class ConfigError extends Error {
  override name = 'ConfigError'
}

const EXTENSIONS = ['ts', 'mts', 'js', 'mjs']
const CONFIG_MODULE = '@theodo/bernard/config'
const PROMPTS_MODULE = '@theodo/bernard/prompts'

type Plain = Record<string, unknown>

const isPlain = (value: unknown): value is Plain => typeof value === 'object' && value !== null && !Array.isArray(value)

/** Plain objects merge key by key, the local one winning; arrays and scalars are replaced whole. */
function deepMerge(team: unknown, local: unknown): unknown {
  if (!isPlain(team) || !isPlain(local)) {
    return local
  }
  const merged: Plain = { ...team }
  for (const [key, value] of Object.entries(local)) {
    if (value === undefined) {
      continue
    }
    merged[key] = key in team ? deepMerge(team[key], value) : value
  }
  return merged
}

/** A runner of another `type` replaces the team's whole: merging would keep fields the new type does not have. */
function mergeLocal(team: Plain, local: Plain): Plain {
  const merged = deepMerge(team, local)
  if (!isPlain(merged)) {
    return local
  }
  const teamRunner = isPlain(team.adapters) ? team.adapters.runner : undefined
  const overrideRunner = isPlain(local.adapters) ? local.adapters.runner : undefined
  if (isPlain(teamRunner) && isPlain(overrideRunner) && teamRunner.type !== overrideRunner.type) {
    merged.adapters = { ...(isPlain(merged.adapters) ? merged.adapters : {}), runner: overrideRunner }
  }
  return merged
}

/** Throws on the first key of the local config that is not in `LOCAL_CONFIG_KEYS`, naming its path. A key that prefixes a dotted allowed path is checked one level down. */
function checkLocalKeys(file: string, local: Plain): void {
  const localKeys: readonly string[] = LOCAL_CONFIG_KEYS
  const list = localKeys.join(', ')
  for (const [key, value] of Object.entries(local)) {
    if (value === undefined) {
      continue
    }
    if (isPlain(value) && localKeys.some((path) => path.startsWith(`${key}.`))) {
      checkSubKeys(file, { key, value })
    } else if (!localKeys.includes(key)) {
      throw new ConfigError(`${file}: "${key}" cannot be set locally (allowed: ${list})`)
    }
  }
}

function checkSubKeys(file: string, { key, value }: { key: string; value: Plain }): void {
  const localKeys: readonly string[] = LOCAL_CONFIG_KEYS
  for (const sub of Object.keys(value)) {
    if (!localKeys.includes(`${key}.${sub}`)) {
      throw new ConfigError(`${file}: "${key}.${sub}" cannot be set locally (allowed: ${localKeys.join(', ')})`)
    }
  }
}

const PIPELINES_KEYS = ['pipelines', 'segments', 'handoffs']

/** The keys of `.factory/pipelines.*`: `pipelines`, and `segments` and `handoffs` when it sets them. Any other is refused. */
function pipelinesOf(file: string, exported: unknown): Plain {
  if (!isPlain(exported)) {
    throw new ConfigError(`${file}: export default definePipelines({ pipelines: { … } })`)
  }
  const unknown = Object.keys(exported).find((key) => !PIPELINES_KEYS.includes(key))
  if (unknown !== undefined) {
    throw new ConfigError(
      `${file}: "${unknown}" cannot be set in the pipelines file (allowed: ${PIPELINES_KEYS.join(', ')})`,
    )
  }
  if (!Object.hasOwn(exported, 'pipelines')) {
    throw new ConfigError(`${file}: declare at least one pipeline, under "pipelines"`)
  }
  return exported
}

const findFile = (factoryDir: string, base: string) =>
  EXTENSIONS.map((ext) => join(factoryDir, `${base}.${ext}`)).find((path) => existsSync(path))

export const localConfigFile = (factoryDir: string) => findFile(factoryDir, 'factory.local')

const NamesHarness = z.looseObject({ harness: HarnessName })

function checkLocalHarness(
  local: Plain,
  { team, file, localFile }: { team: unknown; file: string; localFile: string },
): HarnessName | undefined {
  if (local.harness === undefined) {
    return undefined
  }
  const parsed = NamesHarness.safeParse(team)
  if (!parsed.success) {
    throw new ConfigError(`${file}: invalid config\n${z.prettifyError(parsed.error)}`)
  }
  const { harness } = parsed.data
  const allowed = HARNESSES_READING[harness]
  if (!allowed.some((name) => name === local.harness)) {
    throw new ConfigError(
      `${localFile}: the harness "${local.harness}" does not read the files rendered for the team's "${harness}" (allowed: ${allowed.join(', ')})`,
    )
  }
  return harness
}

export function loadTeamConfig(factoryDir: string): Promise<FactoryConfig> {
  return load(factoryDir, { localFile: undefined, env: {} })
}

export const MAX_WORKSPACES = 'BERNARD_MAX_WORKSPACES'

const MAX_WORKSPACES_ENV = { maxWorkspaces: { name: MAX_WORKSPACES, secret: false } } as const satisfies EnvSpec

function withMaxWorkspaces(
  config: unknown,
  { env, local }: { env: Record<string, string | undefined>; local: Plain | undefined },
): unknown {
  const { maxWorkspaces: value } = readEnv(MAX_WORKSPACES_ENV, env)
  const adapters = isPlain(config) ? config.adapters : undefined
  const runner = isPlain(adapters) ? adapters.runner : undefined
  const localRunner = isPlain(local?.adapters) ? local.adapters.runner : undefined
  const setLocally = isPlain(localRunner) && localRunner.maxWorkspaces !== undefined
  if (value === undefined || !isPlain(config) || !isPlain(adapters) || !isPlain(runner) || setLocally) {
    return config
  }
  if (!/^\d+$/.test(value)) {
    throw new ConfigError(`${MAX_WORKSPACES}: "${value}" is no whole number of workspaces`)
  }
  return { ...config, adapters: { ...adapters, runner: { ...runner, maxWorkspaces: Number(value) } } }
}

/**
 * Loads and validates `.factory/factory.config.*`, with `.factory/factory.local.*` merged over it when the developer
 * has one: it may set `LOCAL_CONFIG_KEYS` only. `MAX_WORKSPACES` in `env` sets the runner's limit, unless the local
 * file does. `.factory/pipelines.*`, when the project has one, sets `pipelines`,
 * `segments` and `handoffs`, which the config itself cannot set. The whole is validated as one config, whose
 * `teamHarness` is the one the files are rendered for, and `harness` the one the sessions run on.
 */
export function loadConfig(factoryDir: string, env: Record<string, string | undefined> = {}): Promise<FactoryConfig> {
  return load(factoryDir, { localFile: localConfigFile(factoryDir), env })
}

async function load(
  factoryDir: string,
  { localFile, env }: { localFile: string | undefined; env: Record<string, string | undefined> },
): Promise<FactoryConfig> {
  const file = findFile(factoryDir, 'factory.config')
  if (!file) {
    throw new ConfigError(`no factory config found in ${factoryDir} (expected factory.config.${EXTENSIONS[0]})`)
  }

  // bernard hands the config its own `defineConfig`, so a config also loads where the package is not installed.
  const virtualModules = { [CONFIG_MODULE]: configModule, [PROMPTS_MODULE]: promptsModule }
  // Warning: jiti tries each extension in several folders for an import it does not find as written, as `./plan.js` for
  // `plan.ts`, on every load: its own list of 9 doubles that.
  const jiti = createJiti(import.meta.url, { virtualModules, extensions: EXTENSIONS.map((ext) => `.${ext}`) })
  const importFile = (path: string) => importConfigFile(jiti, path)
  let exported: unknown = await importFile(file)
  const pipelinesPath = join(factoryDir, `pipelines.${EXTENSIONS[0]}`)
  const config = exported
  const inConfig = isPlain(config) ? PIPELINES_KEYS.filter((key) => Object.hasOwn(config, key)) : []
  if (inConfig.length > 0) {
    throw new ConfigError(
      `${file}: ${inConfig.map((key) => `"${key}"`).join(', ')} cannot be set in the config: declare them in ${pipelinesPath}, with definePipelines`,
    )
  }

  let teamHarness: HarnessName | undefined
  let local: Plain | undefined
  if (localFile) {
    const parsedLocal = z.looseObject({}).safeParse(await importFile(localFile))
    if (!parsedLocal.success) {
      throw new ConfigError(`${localFile}: invalid config\n${z.prettifyError(parsedLocal.error)}`)
    }
    checkLocalKeys(localFile, parsedLocal.data)
    teamHarness = checkLocalHarness(parsedLocal.data, { team: exported, file, localFile })
    local = parsedLocal.data
    exported = isPlain(exported) ? mergeLocal(exported, local) : exported
  }
  exported = withMaxWorkspaces(exported, { env, local })

  const pipelinesFile = findFile(factoryDir, 'pipelines')
  if (pipelinesFile && isPlain(exported)) {
    const pipelines: unknown = await importFile(pipelinesFile)
    exported = { ...exported, ...pipelinesOf(pipelinesFile, pipelines) }
  }

  const parsed = factoryConfigSchema(RENDERED_FOLDERS, teamHarness).safeParse(exported)
  if (!parsed.success) {
    const configFiles = localFile ? `${file} and ${localFile}` : file
    throw new ConfigError(invalidFiles(parsed.error, { configFiles, pipelinesFile }))
  }
  checkScripts(factoryDir, parsed.data)
  checkSkills(factoryDir, parsed.data)
  return parsed.data
}

async function importConfigFile(jiti: Jiti, file: string): Promise<unknown> {
  try {
    return await jiti.import(file, { default: true })
  } catch (error) {
    throw new ConfigError(`${file}: cannot load\n${thrownMessage(error)}`, { cause: error })
  }
}

/** The issues of the config and those of the pipelines file, each under the file at fault. */
function invalidFiles(
  error: z.ZodError,
  { configFiles, pipelinesFile }: { configFiles: string; pipelinesFile: string | undefined },
): string {
  const inPipelines = (issue: z.core.$ZodIssue) =>
    pipelinesFile !== undefined && PIPELINES_KEYS.includes(String(issue.path[0]))
  const ofConfig = error.issues.filter((issue) => !inPipelines(issue))
  const ofPipelines = error.issues.filter(inPipelines)
  return [
    ...(ofConfig.length > 0 ? [`${configFiles}: invalid config\n${z.prettifyError(new z.ZodError(ofConfig))}`] : []),
    ...(ofPipelines.length > 0
      ? [`${pipelinesFile}: invalid pipelines\n${z.prettifyError(new z.ZodError(ofPipelines))}`]
      : []),
  ].join('\n')
}

function checkSkills(factoryDir: string, config: FactoryConfig): void {
  try {
    renderSkills(config, promptContext(config))
  } catch (error) {
    if (!(error instanceof RenderError)) {
      throw error
    }
    throw new ConfigError(`${factoryDir}: ${error.message}`, { cause: error })
  }
}

function checkScripts(factoryDir: string, config: FactoryConfig): void {
  const steps = [
    ...Object.entries(config.segments).flatMap(([name, segment]) =>
      Object.entries(segment.steps).map(([step, definition]) => ({
        at: `segment "${name}" step "${step}"`,
        definition,
      })),
    ),
    ...Object.entries(config.pipelines ?? {}).flatMap(([name, pipeline]) => [
      ...Object.entries(pipeline.upstream.steps).map(([step, definition]) => ({
        at: `pipeline "${name}" upstream step "${step}"`,
        definition,
      })),
      ...Object.entries(pipeline.downstream.steps).map(([step, definition]) => ({
        at: `pipeline "${name}" downstream step "${step}"`,
        definition,
      })),
      ...Object.entries(pipeline.delivery.graphs).flatMap(([graph, { steps: graphSteps }]) =>
        Object.entries(graphSteps).map(([step, definition]) => ({
          at: `pipeline "${name}" graph "${graph}" step "${step}"`,
          definition,
        })),
      ),
    ]),
  ]
  for (const { at, definition } of steps) {
    if (!isCommand(definition) || !('script' in definition)) {
      continue
    }
    const path = join(factoryDir, 'scripts', definition.script)
    if (!existsSync(path)) {
      throw new ConfigError(`${at}: script "${definition.script}" not found, expected ${path}`)
    }
    try {
      accessSync(path, constants.X_OK)
    } catch {
      throw new ConfigError(`${at}: script "${definition.script}" is not executable, run chmod +x ${path}`)
    }
  }
}
