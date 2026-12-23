import { randomBytes } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join } from 'node:path'
import { parseJson } from '@bernard/contracts/json'
import { z } from 'zod'
import { ConfigError } from '#cli/config.ts'
import { exec } from '#cli/processes/process.ts'
import { sleep } from '#cli/time.ts'
import type { CoderEnv } from './env.ts'

/** Where the local Coder answers from this machine. */
export const LOCAL_CODER_URL = 'http://localhost:7080'

/** The Docker network the local Coder and its workspaces share. */
export const LOCAL_CODER_NETWORK = 'bernard'

const CONTAINER = 'bernard-coder'
const IMAGE = 'ghcr.io/coder/coder:v2.38.3'
const DOCKER_SOCKET = '/var/run/docker.sock'
const DOCKER_SOCKET_MOUNT = `${DOCKER_SOCKET}:${DOCKER_SOCKET}`
const ADMIN = { username: 'admin', email: 'admin@bernard.local', name: 'Bernard' }

export interface LocalCoder {
  say: (line: string) => void
  /** Where the config folder comes from. */
  env: CoderEnv
  /** Where the admin's password is kept. Default: ~/.config/bernard/local-coder-password. */
  passwordFile?: string
  /** How long to wait for the Coder to answer once started, in milliseconds. */
  timeout?: number
  /** Where the Coder answers. Default: {@link LOCAL_CODER_URL}. */
  url?: string
}

/**
 * Starts the local Coder in Docker unless it already answers, creates its admin on the first start, and signs
 * the Coder CLI in to it. The container and its volume are left running for the next runs, and Docker restarts the
 * container when the Coder exits, until it is stopped.
 */
export async function ensureLocalCoder({
  say,
  env,
  passwordFile = defaultPasswordFile(env),
  timeout = 180_000,
  url = LOCAL_CODER_URL,
}: LocalCoder): Promise<void> {
  if (!(await healthy(url))) {
    await startContainer(say)
    await waitHealthy(url, timeout)
  }
  const password = adminPassword(passwordFile)
  if (!(await hasFirstUser(url))) {
    say(`creating the admin of the local Coder, its password in ${passwordFile}`)
    await api(url, { path: '/api/v2/users/first', body: { ...ADMIN, password, trial: false } })
  }
  if ((await exec('coder', { args: ['whoami'] })).stdout.includes(url)) {
    return
  }
  const login = await fetch(`${url}/api/v2/users/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: ADMIN.email, password }),
  })
  if (!login.ok) {
    throw new ConfigError(
      `the Coder at ${url} refuses the admin of ${passwordFile}: it is not the one bernard starts, stop it`,
    )
  }
  const { session_token: token } = parseJson(z.object({ session_token: z.string() }), {
    text: await login.text(),
    file: `the answer of ${url} to the admin's login`,
  })
  say(`signing the Coder CLI in to ${url}`)
  const result = await exec('coder', { args: ['login', url, '--token', token, '--use-token-as-session'] })
  if (result.code !== 0) {
    throw new ConfigError(`coder login failed: ${result.stderr.trim()}`)
  }
}

async function startContainer(say: (line: string) => void): Promise<void> {
  if ((await exec('docker', { args: ['container', 'inspect', CONTAINER] })).code === 0) {
    say(`starting the local Coder, container ${CONTAINER}`)
    await docker(['update', '--restart', 'unless-stopped', CONTAINER])
    await docker(['start', CONTAINER])
    return
  }
  if ((await exec('docker', { args: ['network', 'inspect', LOCAL_CODER_NETWORK] })).code !== 0) {
    await docker(['network', 'create', LOCAL_CODER_NETWORK])
  }
  const socketGroup = await dockerSocketGroup()
  say(`starting the local Coder in Docker at ${LOCAL_CODER_URL}, container ${CONTAINER}`)
  await docker([
    'run',
    '--detach',
    // Warning: the Coder exits when it wakes from a sleep that froze Docker's VM (its pubsub watchdog times out):
    // Docker starts it again.
    '--restart',
    'unless-stopped',
    '--name',
    CONTAINER,
    '--network',
    LOCAL_CODER_NETWORK,
    '--publish',
    '127.0.0.1:7080:7080',
    // The home directory, not ~/.config: a new volume takes the ownership of the image's folder it covers.
    '--volume',
    `${CONTAINER}:/home/coder`,
    '--volume',
    DOCKER_SOCKET_MOUNT,
    // WARNING: the image's user joins the Docker socket's group to create the workspaces: root's group in Docker
    // Desktop's VM, the `docker` group on a native Linux Docker.
    '--group-add',
    socketGroup,
    '--env',
    'CODER_HTTP_ADDRESS=0.0.0.0:7080',
    '--env',
    `CODER_ACCESS_URL=http://${CONTAINER}:7080`,
    '--env',
    'CODER_TELEMETRY_ENABLE=false',
    '--env',
    'CODER_UPDATE_CHECK=false',
    // One provisioner: the provisioners of one server share Terraform's plugin cache, which concurrent builds
    // corrupt (a truncated provider, or a checksum mismatch) when tickets start their workspaces at once.
    '--env',
    'CODER_PROVISIONER_DAEMONS=1',
    IMAGE,
  ])
}

async function dockerSocketGroup(): Promise<string> {
  const args = [
    'run',
    '--rm',
    '--volume',
    DOCKER_SOCKET_MOUNT,
    '--entrypoint',
    'stat',
    IMAGE,
    '-c',
    '%g',
    DOCKER_SOCKET,
  ]
  const result = await exec('docker', { args })
  const group = result.stdout.trim()
  if (result.code !== 0 || !/^\d+$/.test(group)) {
    throw new ConfigError(
      `cannot read the group of the Docker socket with \`docker ${args.join(' ')}\`: ${result.stderr.trim()}`,
    )
  }
  return group
}

async function docker(args: string[]): Promise<void> {
  const result = await exec('docker', { args })
  if (result.code !== 0) {
    throw new ConfigError(`docker ${args[0]} failed: ${result.stderr.trim()}`)
  }
}

async function healthy(url: string): Promise<boolean> {
  try {
    return (await fetch(`${url}/healthz`)).ok
  } catch {
    return false
  }
}

async function waitHealthy(url: string, timeout: number): Promise<void> {
  const deadline = Date.now() + timeout
  while (Date.now() < deadline) {
    if (await healthy(url)) {
      return
    }
    await sleep(1000)
  }
  throw new ConfigError(`the local Coder did not answer at ${url}: see \`docker logs ${CONTAINER}\``)
}

async function hasFirstUser(url: string): Promise<boolean> {
  return (await fetch(`${url}/api/v2/users/first`)).ok
}

async function api(url: string, { path, body }: { path: string; body: unknown }): Promise<void> {
  const response = await fetch(`${url}${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })
  if (!response.ok) {
    throw new ConfigError(`the local Coder refused ${path}: ${await response.text()}`)
  }
}

function adminPassword(file: string): string {
  if (existsSync(file)) {
    return readFileSync(file, 'utf8').trim()
  }
  const password = randomBytes(12).toString('hex')
  mkdirSync(dirname(file), { recursive: true })
  writeFileSync(file, `${password}\n`, { mode: 0o600 })
  return password
}

function defaultPasswordFile(env: CoderEnv): string {
  return join(env.configHome ?? join(homedir(), '.config'), 'bernard', 'local-coder-password')
}
