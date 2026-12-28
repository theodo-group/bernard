import { chmodSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { tempFolder } from '@bernard/testing/temp-folder'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ensureLocalCoder } from '#cli/adapters/coder/local-server.ts'
import { checkCoderRunner } from '#cli/adapters/coder/runner.ts'
import type { CoderSetup } from '#cli/adapters/coder/setup.ts'
import { testEnv } from '#cli-test/helpers/machine/test-env.ts'

vi.mock('#cli/adapters/coder/local-server.ts', async (original) => ({
  ...(await original<typeof import('#cli/adapters/coder/local-server.ts')>()),
  ensureLocalCoder: vi.fn(async () => writeFileSync(join(dir, 'logged-in'), '')),
}))

// A fake `coder` on PATH: it logs its calls, and serves the templates of a deployment kept in a folder, each with
// its versions and the name of its active one, which stands for its id.
const FAKE_CODER = `#!/bin/sh
echo "$*" >> "$FAKE_CODER_DIR/calls"
t="$FAKE_CODER_DIR/templates"
case "$1" in
  whoami) [ -e "$FAKE_CODER_DIR/logged-in" ] && cat "$FAKE_CODER_DIR/logged-in" || exit 1 ;;
  login) touch "$FAKE_CODER_DIR/logged-in" ;;
  templates)
    case "$2" in
      list) printf '['; sep=''; for n in $(ls "$t"); do printf '%s{"Template":{"name":"%s","active_version_id":"%s"}}' "$sep" "$n" "$(cat "$t/$n/.active")"; sep=','; done; printf ']' ;;
      pull) mkdir -p "$4" && cp "$t/$3/versions/$(cat "$t/$3/.active")"/*.tf "$4"/ ;;
      push) mkdir -p "$t/$3/versions/$7" && cp "$5"/* "$5"/.terraform.lock.hcl "$t/$3/versions/$7"/ && echo "$7" > "$t/$3/.active" ;;
      versions)
        case "$3" in
          list) printf '['; sep=''; for v in $(ls "$t/$4/versions"); do printf '%s{"TemplateVersion":{"id":"%s","name":"%s"}}' "$sep" "$v" "$v"; sep=','; done; printf ']' ;;
          promote) echo "$7" > "$t/$5/.active" ;;
        esac ;;
    esac ;;
esac
`

const MISMATCHED = `
data "coder_parameter" "git_repo" {
  name = "git_repo"
}

data "coder_parameter" "lang" {
  display_name = "Languages"
  name         = "languages"
}
`

const CORE_TEMPLATE = join(import.meta.dirname, '../../../../core/coder/template')
const REFERENCE = readFileSync(join(CORE_TEMPLATE, 'main.tf'), 'utf8')
const PROJECT_DOCKERFILE = 'FROM node:24-trixie\nRUN apt-get update && apt-get install -y tmux libnspr4\n'

let dir: string

beforeEach(() => {
  dir = tempFolder('factory-coder-')
  mkdirSync(join(dir, 'bin'))
  mkdirSync(join(dir, 'templates'))
  writeFileSync(join(dir, 'bin', 'coder'), FAKE_CODER)
  chmodSync(join(dir, 'bin', 'coder'), 0o755)
  writeFileSync(join(dir, 'logged-in'), '')
  vi.stubEnv('PATH', testEnv({ fakes: [join(dir, 'bin')] }).PATH)
  vi.stubEnv('FAKE_CODER_DIR', dir)
})

afterEach(() => {
  vi.unstubAllEnvs()
  vi.mocked(ensureLocalCoder).mockClear()
})

const template = (terraform: string, version = 'by-hand') => {
  const name = 'bernard'
  mkdirSync(join(dir, 'templates', name, 'versions', version), { recursive: true })
  writeFileSync(join(dir, 'templates', name, 'versions', version, 'main.tf'), terraform)
  writeFileSync(join(dir, 'templates', name, '.active'), version)
}
const active = (name: string) => readFileSync(join(dir, 'templates', name, '.active'), 'utf8').trim()
const pushed = (name: string, file: string) =>
  readFileSync(join(dir, 'templates', name, 'versions', active(name), file), 'utf8')
const calls = () => (existsSync(join(dir, 'calls')) ? readFileSync(join(dir, 'calls'), 'utf8').trim().split('\n') : [])
const pushes = () => calls().filter((call) => call.startsWith('templates push'))
const setup = (overrides: Partial<CoderSetup> = {}): CoderSetup => ({
  yes: false,
  env: {},
  say: () => undefined,
  ...overrides,
})
const check = (given: CoderSetup, runner: { local?: boolean; dockerfile?: string } = {}) =>
  checkCoderRunner(
    { template: 'bernard', repo: 'org/repo', supervisor: 'none', ...runner },
    { checkout: { root: dir, scratch: 'scratch' }, setup: given },
  )
const projectDockerfile = () => {
  mkdirSync(join(dir, '.factory', 'coder'), { recursive: true })
  writeFileSync(join(dir, '.factory', 'coder', 'Dockerfile'), PROJECT_DOCKERFILE)
  return '.factory/coder/Dockerfile'
}

describe('the Coder setup check', () => {
  it('refuses a template that lacks the runner’s parameters, naming them, without a terminal', async () => {
    template(MISMATCHED)
    await expect(check(setup())).rejects.toThrow(
      /bernard lacks the parameters repo, branch, base, with_db .*rerun with --yes/,
    )
    expect(pushes()).toEqual([])
  })

  it('replaces a mismatched template with the reference template under --yes', async () => {
    template(MISMATCHED)
    await check(setup({ yes: true, env: { ghToken: 'secret' } }))
    expect(pushes()).toEqual([
      expect.stringMatching(
        /^templates push bernard --directory .*\/scratch\/coder\/template --name [0-9a-f]{16} --variable github_token=secret --yes$/,
      ),
    ])
    await check(setup())
  })

  it('pushes the reference template with the gh CLI’s token when GH_TOKEN is unset', async () => {
    writeFileSync(join(dir, 'bin', 'gh'), '#!/bin/sh\necho gho_token\n')
    chmodSync(join(dir, 'bin', 'gh'), 0o755)
    await check(setup({ yes: true }))
    expect(pushes()).toEqual([expect.stringMatching(/--variable github_token=gho_token --yes$/)])
  })

  it('pushes the reference template on the bernard network to the local Coder', async () => {
    writeFileSync(join(dir, 'logged-in'), 'Coder is running at http://localhost:7080\n')
    await check(setup({ yes: true, env: { ghToken: 'secret' } }))
    expect(pushes()).toEqual([
      expect.stringMatching(/--variable github_token=secret --variable coder_network=bernard --yes$/),
    ])
  })

  it('asks before creating a missing template, and refuses when told no', async () => {
    const questions: string[] = []
    const ask = async (question: string) => {
      questions.push(question)
      return false
    }
    await expect(check(setup({ ask }))).rejects.toThrow(/bernard does not exist/)
    expect(questions).toEqual(['Create template bernard from the reference template? (Y/n) '])
    expect(pushes()).toEqual([])
  })

  it('logs in from CODER_URL and CODER_SESSION_TOKEN', async () => {
    template(REFERENCE)
    rmSync(join(dir, 'logged-in'))
    const env = { url: 'https://coder.example', sessionToken: 'token' }
    await check(setup({ env }))
    expect(calls()).toContain('login https://coder.example --token token --use-token-as-session')
  })

  it('refuses to log in without a terminal or the login variables, naming them', async () => {
    rmSync(join(dir, 'logged-in'))
    await expect(check(setup())).rejects.toThrow(/coder login <url>.*CODER_URL and CODER_SESSION_TOKEN.*local: true/)
    expect(calls()).toEqual(['whoami'])
  })

  it('offers a local Coder when not logged in, and falls back to `coder login` when told no', async () => {
    template(REFERENCE)
    rmSync(join(dir, 'logged-in'))
    const questions: string[] = []
    const ask = async (question: string) => {
      questions.push(question)
      return false
    }
    await check(setup({ ask }))
    expect(questions).toEqual([
      'The Coder CLI is not logged in. Start a local Coder in Docker at http://localhost:7080? (Y/n) ',
    ])
    expect(calls()).toContain('login')
  })

  it('starts a local Coder when told yes, without `coder login`', async () => {
    template(REFERENCE)
    rmSync(join(dir, 'logged-in'))
    const env = { configHome: '/config' }
    await check(setup({ ask: async () => true, env }))
    expect(ensureLocalCoder).toHaveBeenCalledWith({ say: expect.any(Function), env })
    expect(calls().filter((call) => call.startsWith('login'))).toEqual([])
    expect(calls()).toContain('templates list --output json')
  })

  it('refuses with the failing coder command and its error', async () => {
    writeFileSync(
      join(dir, 'bin', 'coder'),
      '#!/bin/sh\n[ "$1" = whoami ] && exit 0\necho "[info] noise" >&2\necho "no deployment" >&2\nexit 1\n',
    )
    await expect(check(setup())).rejects.toThrow(/^coder templates failed: no deployment$/)
  })
})

describe('the workspace image', () => {
  it('is built from the project’s Dockerfile, pushed beside the reference template’s main.tf', async () => {
    await check(setup({ yes: true, env: { ghToken: 'secret' } }), { dockerfile: projectDockerfile() })
    expect(pushed('bernard', 'Dockerfile')).toBe(PROJECT_DOCKERFILE)
    expect(pushed('bernard', 'main.tf')).toBe(REFERENCE)
  })

  it.each(['tools.Dockerfile', '.terraform.lock.hcl'])(
    'keeps the reference template’s %s under the project’s Dockerfile',
    async (file) => {
      await check(setup({ yes: true, env: { ghToken: 'secret' } }), { dockerfile: projectDockerfile() })
      expect(pushed('bernard', file)).toBe(readFileSync(join(CORE_TEMPLATE, file), 'utf8'))
    },
  )

  it('is the reference template’s when the runner names no Dockerfile', async () => {
    await check(setup({ yes: true, env: { ghToken: 'secret' } }))
    expect(pushed('bernard', 'Dockerfile')).toBe(readFileSync(join(CORE_TEMPLATE, 'Dockerfile'), 'utf8'))
  })

  it('refuses a Dockerfile the project does not have', async () => {
    await expect(check(setup({ yes: true }), { dockerfile: 'missing/Dockerfile' })).rejects.toThrow(
      /the runner's dockerfile missing\/Dockerfile does not exist/,
    )
  })
})

describe('the template version on the local Coder', () => {
  const said: string[] = []
  const local = (yes = false) => setup({ yes, env: { ghToken: 'secret' }, say: (line) => said.push(line) })
  beforeEach(() => {
    said.length = 0
  })

  it('pushes the folder without asking when the template runs another version, and says so', async () => {
    template(REFERENCE, 'older')
    await check(local(), { local: true, dockerfile: projectDockerfile() })
    expect(pushes()).toEqual([expect.stringMatching(/--name [0-9a-f]{16} /)])
    expect(said).toContainEqual(expect.stringMatching(/^Coder template bernard runs version older, not [0-9a-f]{16}/))
    expect(pushed('bernard', 'Dockerfile')).toBe(PROJECT_DOCKERFILE)
  })

  it('pushes nothing when the template runs the folder’s version', async () => {
    await check(local(true), { local: true, dockerfile: projectDockerfile() })
    await check(local(), { local: true, dockerfile: projectDockerfile() })
    expect(pushes()).toHaveLength(1)
  })

  it('pushes again once the project’s Dockerfile changed', async () => {
    const dockerfile = projectDockerfile()
    await check(local(true), { local: true, dockerfile })
    writeFileSync(join(dir, dockerfile), `${PROJECT_DOCKERFILE}RUN true\n`)
    await check(local(), { local: true, dockerfile })
    expect(pushes()).toHaveLength(2)
    expect(pushed('bernard', 'Dockerfile')).toBe(`${PROJECT_DOCKERFILE}RUN true\n`)
  })

  it('promotes the folder’s version when it was pushed before, instead of pushing it again', async () => {
    await check(local(true), { local: true })
    const version = active('bernard')
    template(REFERENCE, 'older')
    await check(local(), { local: true })
    expect(pushes()).toHaveLength(1)
    expect(calls()).toContain(`templates versions promote --template bernard --template-version ${version}`)
    expect(active('bernard')).toBe(version)
  })
})

describe('the template version on a shared Coder', () => {
  it('warns with the push command, and pushes nothing', async () => {
    template(REFERENCE, 'older')
    const said: string[] = []
    await check(setup({ yes: true, say: (line) => said.push(line) }), { dockerfile: projectDockerfile() })
    expect(pushes()).toEqual([])
    expect(said).toEqual([
      expect.stringMatching(
        /^warning: Coder template bernard runs version older, not [0-9a-f]{16}, .*`coder templates push bernard --directory .*\/scratch\/coder\/template --name [0-9a-f]{16} --variable github_token=\$GH_TOKEN --yes`$/,
      ),
    ])
    expect(active('bernard')).toBe('older')
  })
})
