import { chmodSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createServer, type Server } from 'node:http'
import { join } from 'node:path'
import { tempFolder } from '@bernard/testing/temp-folder'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ensureLocalCoder } from '#cli/adapters/coder/local-server.ts'
import { testEnv } from '#cli-test/helpers/machine/test-env.ts'

// A fake `docker` and `coder` on PATH: they log their calls. `docker run` brings the fake Coder API up.
const FAKE_DOCKER = `#!/bin/sh
echo "docker $*" >> "$FAKE_DIR/calls"
case "$1" in
  container) [ -e "$FAKE_DIR/container" ] || exit 1 ;;
  network) [ "$2" = create ] && touch "$FAKE_DIR/network" || [ -e "$FAKE_DIR/network" ] || exit 1 ;;
  run) case "$*" in
    *"--entrypoint stat"*) [ -e "$FAKE_DIR/socket-group" ] && cat "$FAKE_DIR/socket-group" || { echo "no such socket" >&2; exit 1; } ;;
    *) touch "$FAKE_DIR/container" "$FAKE_DIR/up" ;;
  esac ;;
  start) touch "$FAKE_DIR/container" "$FAKE_DIR/up" ;;
esac
`
const FAKE_CODER = `#!/bin/sh
echo "coder $*" >> "$FAKE_DIR/calls"
case "$1" in
  whoami) [ -e "$FAKE_DIR/signed-in" ] && echo "Coder is running at $(cat "$FAKE_DIR/signed-in")" || exit 1 ;;
  login) echo "$2" > "$FAKE_DIR/signed-in" ;;
esac
`

let dir: string
let server: Server
let url: string
let admin: { email: string; password: string } | undefined

beforeEach(async () => {
  dir = tempFolder('factory-local-coder-')
  mkdirSync(join(dir, 'bin'))
  for (const [name, script] of [
    ['docker', FAKE_DOCKER],
    ['coder', FAKE_CODER],
  ] as const) {
    writeFileSync(join(dir, 'bin', name), script)
    chmodSync(join(dir, 'bin', name), 0o755)
  }
  vi.stubEnv('PATH', testEnv({ fakes: [join(dir, 'bin')] }).PATH)
  vi.stubEnv('FAKE_DIR', dir)
  writeFileSync(join(dir, 'socket-group'), '999\n')
  admin = undefined
  server = createServer((request, response) => {
    let body = ''
    request.on('data', (chunk) => {
      body += chunk
    })
    request.on('end', () => {
      const [status, reply] = answer({ method: request.method, path: request.url, body: body })
      response.writeHead(status).end(reply)
    })
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  const address = server.address()
  if (address === null || typeof address === 'string') {
    throw new Error('the fake Coder has no port')
  }
  url = `http://127.0.0.1:${address.port}`
})

/** The fake Coder API: the status and body it answers a request with. */
function answer({
  method,
  path,
  body,
}: {
  method: string | undefined
  path: string | undefined
  body: string
}): [number, string?] {
  if (!existsSync(join(dir, 'up'))) {
    return [503]
  }
  if (path === '/healthz') {
    return [200]
  }
  if (path === '/api/v2/users/first' && method === 'GET') {
    return [admin ? 200 : 404]
  }
  if (path === '/api/v2/users/first') {
    admin = JSON.parse(body)
    return [201]
  }
  const { email, password } = JSON.parse(body)
  if (email !== admin?.email || password !== admin?.password) {
    return [401]
  }
  return [200, JSON.stringify({ session_token: 'session' })]
}

afterEach(async () => {
  vi.unstubAllEnvs()
  await new Promise((resolve) => server.close(resolve))
})

const calls = () => (existsSync(join(dir, 'calls')) ? readFileSync(join(dir, 'calls'), 'utf8').trim().split('\n') : [])
const local = () => ({ say: () => undefined, env: {}, passwordFile: join(dir, 'password'), timeout: 5000, url })

describe('the local Coder', () => {
  it('starts the container, creates the admin and signs the CLI in, on a first run', async () => {
    await ensureLocalCoder(local())
    expect(calls().filter((call) => call.startsWith('docker run --detach'))).toEqual([
      expect.stringMatching(
        /--name bernard-coder --network bernard .*--group-add 999 .*CODER_ACCESS_URL=http:\/\/bernard-coder:7080 .*ghcr\.io\/coder\/coder:v/,
      ),
    ])
    expect(calls()).toContain('docker network create bernard')
    expect(admin?.password).toBe(readFileSync(join(dir, 'password'), 'utf8').trim())
    expect(calls()).toContain(`coder login ${url} --token session --use-token-as-session`)
  })

  it('reuses the running Coder and the signed-in CLI on the next runs', async () => {
    await ensureLocalCoder(local())
    const first = calls().length
    await ensureLocalCoder(local())
    expect(calls().slice(first)).toEqual(['coder whoami'])
  })

  it('starts the stopped container instead of creating another, and has Docker restart it from then on', async () => {
    await ensureLocalCoder(local())
    rmSync(join(dir, 'up'))
    await ensureLocalCoder(local())
    expect(calls().filter((call) => /^docker (run --detach|update|start)/.test(call))).toEqual([
      expect.stringMatching(/^docker run .*--restart unless-stopped/),
      'docker update --restart unless-stopped bernard-coder',
      'docker start bernard-coder',
    ])
  })

  it('adds the group of the Docker socket as the Coder image sees it, root in Docker Desktop', async () => {
    writeFileSync(join(dir, 'socket-group'), '0\n')
    await ensureLocalCoder(local())
    expect(calls()).toContain(
      'docker run --rm --volume /var/run/docker.sock:/var/run/docker.sock --entrypoint stat ghcr.io/coder/coder:v2.38.3 -c %g /var/run/docker.sock',
    )
    expect(calls().filter((call) => call.startsWith('docker run --detach'))).toEqual([
      expect.stringMatching(/--group-add 0 /),
    ])
  })

  it('refuses to start the Coder when the group of the Docker socket cannot be read', async () => {
    rmSync(join(dir, 'socket-group'))
    await expect(ensureLocalCoder(local())).rejects.toThrow(
      /cannot read the group of the Docker socket .*no such socket/,
    )
    expect(calls().some((call) => call.startsWith('docker run --detach'))).toBe(false)
  })

  it('reuses the bernard network when it exists', async () => {
    writeFileSync(join(dir, 'network'), '')
    await ensureLocalCoder(local())
    expect(calls()).toContain('docker network inspect bernard')
    expect(calls()).not.toContain('docker network create bernard')
  })

  it('refuses a Coder it did not start, which does not know its admin', async () => {
    writeFileSync(join(dir, 'up'), '')
    admin = { email: 'someone@else', password: 'theirs' }
    await expect(ensureLocalCoder(local())).rejects.toThrow(/refuses the admin .*not the one bernard starts/)
    expect(calls().some((call) => call.startsWith('docker'))).toBe(false)
  })
})
