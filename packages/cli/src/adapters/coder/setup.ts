import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { parseJson } from '@bernard/contracts/json'
import { z } from 'zod'
import { ConfigError } from '#cli/config.ts'
import { githubToken } from '#cli/credentials/credentials.ts'
import { exec } from '#cli/processes/process.ts'
import type { RunnerSetup } from '#cli/runners/runner.ts'
import { coder } from './cli.ts'
import { CODER_ENV, type CoderEnv } from './env.ts'
import { ensureLocalCoder, LOCAL_CODER_NETWORK, LOCAL_CODER_URL } from './local-server.ts'
import type { TemplateFolder } from './template-folder.ts'

/** The parameters the Coder runner passes to `coder create`: a template must define each of them. */
const TEMPLATE_PARAMETERS = ['repo', 'branch', 'base', 'with_db'] as const

/** The runner's setup, with the Coder's variables in place of the process's environment. */
export interface CoderSetup extends Omit<RunnerSetup, 'env'> {
  env: CoderEnv
}

export interface WorkspaceTemplate {
  name: string
  folder: TemplateFolder
  local: boolean
}

const TemplatesSchema = z.array(z.object({ Template: z.object({ name: z.string(), active_version_id: z.string() }) }))
const VersionsSchema = z.array(z.object({ TemplateVersion: z.object({ id: z.string(), name: z.string() }) }))

/**
 * Checks that the Coder CLI is logged in and that the template fits the runner, before the run creates any
 * workspace. Logs in and pushes the reference template when it may; refuses otherwise, naming what to do.
 */
export async function checkCoderSetup(template: WorkspaceTemplate, setup: CoderSetup): Promise<void> {
  await login(setup)
  const { name, folder } = template
  const templates = parseJson(TemplatesSchema, {
    text: (await coder(['templates', 'list', '--output', 'json'])).stdout || '[]',
    file: 'the answer of coder templates list',
  })
  const activeId = templates.find(({ Template }) => Template.name === name)?.Template.active_version_id
  if (activeId === undefined) {
    await pushReference(setup, {
      template,
      versions: new Set(),
      problem: `Coder template ${name} does not exist`,
      question: `Create template ${name} from the reference template? (Y/n) `,
    })
    return
  }
  const versions = await versionsOf(name)
  const active = versions.get(activeId)
  if (active === folder.version) {
    return
  }
  const defined = await parametersOf(name)
  const missing = TEMPLATE_PARAMETERS.filter((parameter) => !defined.has(parameter))
  if (missing.length > 0) {
    await pushReference(setup, {
      template,
      versions: new Set(versions.values()),
      problem: `Coder template ${name} lacks the parameters ${missing.join(', ')} the runner passes`,
      question: `Template ${name} lacks ${missing.join(', ')}. Replace it with the reference template? Its current version stays in its history. (Y/n) `,
    })
    return
  }
  await followFolder(setup, { template, active: active ?? activeId, versions: new Set(versions.values()) })
}

async function followFolder(
  setup: CoderSetup,
  { template, active, versions }: { template: WorkspaceTemplate; active: string; versions: Set<string> },
): Promise<void> {
  const { name, folder } = template
  const drift = `Coder template ${name} runs version ${active}, not ${folder.version}, the one ${folder.dir} makes`
  if (!template.local) {
    setup.say(
      `warning: ${drift}: its workspaces are built from another image or template. Push it with \`${pushCommand(template)}\``,
    )
    return
  }
  setup.say(`${drift}: the local Coder takes it, and updates its outdated workspaces before their next step`)
  await activate(setup, { template, versions })
}

async function login({ ask, env, say }: CoderSetup): Promise<void> {
  if ((await exec('coder', { args: ['whoami'] })).code === 0) {
    return
  }
  const { url, sessionToken: token } = env
  if (url && token) {
    say(`logging in to Coder at ${url}`)
    await coder(['login', url, '--token', token, '--use-token-as-session'])
    return
  }
  if (ask === undefined) {
    throw new ConfigError(
      `the Coder CLI is not logged in: run \`coder login <url>\`, set ${CODER_ENV.url.name} and ${CODER_ENV.sessionToken.name}, or set \`local: true\` on the runner for a Coder in Docker`,
    )
  }
  if (
    !url &&
    (await ask(`The Coder CLI is not logged in. Start a local Coder in Docker at ${LOCAL_CODER_URL}? (Y/n) `))
  ) {
    await ensureLocalCoder({ say, env })
    return
  }
  say('the Coder CLI is not logged in: starting `coder login`')
  const { code } = await exec('coder', { args: ['login', ...(url ? [url] : [])], inherit: true })
  if (code !== 0) {
    throw new ConfigError('`coder login` failed')
  }
}

/** Pushes the reference template as `template`, once `--yes` or the person at the terminal allows it. */
async function pushReference(
  setup: CoderSetup,
  {
    template,
    versions,
    problem,
    question,
  }: { template: WorkspaceTemplate; versions: Set<string>; problem: string; question: string },
): Promise<void> {
  const { ask, yes } = setup
  if (!yes) {
    if (ask === undefined) {
      throw new ConfigError(
        `${problem}: rerun with --yes to push the reference template, or run \`${pushCommand(template)}\``,
      )
    }
    if (!(await ask(question))) {
      throw new ConfigError(`${problem}: push one that fits the runner, see docs/overlay/coder.md`)
    }
  }
  await activate(setup, { template, versions })
}

const pushCommand = ({ name, folder }: WorkspaceTemplate) =>
  `coder templates push ${name} --directory ${folder.dir} --name ${folder.version} --variable github_token=$${CODER_ENV.ghToken.name} --yes`

async function activate(
  { ask, env, say }: CoderSetup,
  { template: { name, folder }, versions }: { template: WorkspaceTemplate; versions: Set<string> },
): Promise<void> {
  if (versions.has(folder.version)) {
    say(`promoting version ${folder.version} of Coder template ${name}, pushed before`)
    await coder(['templates', 'versions', 'promote', '--template', name, '--template-version', folder.version])
    return
  }
  const token = env.ghToken || env.githubToken || (await githubToken({ interactive: ask !== undefined, say }))
  const local = (await exec('coder', { args: ['whoami'] })).stdout.includes(LOCAL_CODER_URL)
  say(`pushing ${folder.dir} as version ${folder.version} of Coder template ${name}`)
  await coder([
    'templates',
    'push',
    name,
    '--directory',
    folder.dir,
    '--name',
    folder.version,
    '--variable',
    `github_token=${token}`,
    ...(local ? ['--variable', `coder_network=${LOCAL_CODER_NETWORK}`] : []),
    '--yes',
  ])
}

async function versionsOf(template: string): Promise<Map<string, string>> {
  const versions = parseJson(VersionsSchema, {
    text: (await coder(['templates', 'versions', 'list', template, '--output', 'json'])).stdout || '[]',
    file: 'the answer of coder templates versions list',
  })
  return new Map(versions.map(({ TemplateVersion }) => [TemplateVersion.id, TemplateVersion.name]))
}

/** The parameters the template's active version defines, read from its Terraform source. */
async function parametersOf(template: string): Promise<Set<string>> {
  const dir = mkdtempSync(join(tmpdir(), 'bernard-template-'))
  try {
    const source = join(dir, 'source')
    await coder(['templates', 'pull', template, source, '--yes'])
    return new Set(parameterNames(readTerraform(source)))
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

/** The `name` of each `coder_parameter` data source. */
function parameterNames(terraform: string): string[] {
  const blocks = terraform.matchAll(/data\s+"coder_parameter"\s+"[^"]+"\s*\{([\s\S]*?)\n\}/g)
  return [...blocks].flatMap(([, body]) => body?.match(/^\s*name\s*=\s*"([^"]+)"/m)?.[1] ?? [])
}

function readTerraform(dir: string): string {
  return readdirSync(dir)
    .filter((file) => file.endsWith('.tf'))
    .map((file) => readFileSync(join(dir, file), 'utf8'))
    .join('\n')
}
