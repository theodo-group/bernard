import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, readdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { tempFolder } from '@bernard/testing/temp-folder'
import { describe, expect, it } from 'vitest'
import { installFake, writeScenario } from '#cli-test/helpers/fakes/forges.ts'
import { bin, factory, gitlabProject, project, VERSION } from '#cli-test/helpers/projects/bin-fixtures.ts'

const SINCE = new Date().toISOString()

describe('bernard', () => {
  it.each(['--help', '-h'])('prints the overview on stdout for %s', (flag) => {
    const { status, stdout, stderr } = factory(flag)
    expect(status).toBe(0)
    const names = stdout
      .split('\n')
      .filter((line) => /^ {2}[a-z]/.test(line))
      .map((line) => line.trim().split(/ {2,}/)[0])
    expect(names).toEqual([
      'init',
      'sync',
      'pipeline',
      'slots',
      'run',
      'resume',
      'optimise digest',
      'optimise scope',
      'optimise tickets',
      'maintenance scope',
      'interventions export',
      'block',
      'attach',
      'status',
      'view',
      'merge',
      'pull',
      'ready-for-review',
      'review-bundle',
      'coder up',
    ])
    expect(stdout).toMatch(/^ {2}sync +render the core and the overlay into the harness files$/m)
    expect(stdout).toContain('Run `bernard <command> --help` for its guide.')
    expect(stderr).toBe('')
  })

  it.each([
    {
      line: 'rnu',
      error: 'unknown command "rnu". Did you mean "run"?',
      synopsis: 'bernard run [<slug|tracker key>]',
      hint: 'bernard run --help',
    },
    {
      line: 'optimize',
      error: 'Did you mean "optimise"?',
      synopsis: 'bernard optimise scope [-C <project>]',
      hint: 'bernard optimise digest --help',
    },
    {
      line: 'optimise',
      error: 'unknown command "optimise"',
      synopsis: 'bernard optimise tickets [-C <project>]',
      hint: 'bernard optimise digest --help',
    },
    { line: 'coder', error: 'Did you mean "coder up"?', synopsis: 'bernard coder up', hint: 'bernard coder up --help' },
    {
      line: 'run --bogus',
      error: "Unknown option '--bogus'",
      synopsis: 'bernard run [<slug|tracker key>]',
      hint: 'bernard run --help',
    },
    {
      line: 'run -p',
      error: "Option '-p, --pipeline <value>' argument missing",
      synopsis: 'bernard run [<slug|tracker key>]',
      hint: 'bernard run --help',
    },
    {
      line: 'view extra',
      error: 'bernard view takes no operand: extra',
      synopsis: 'bernard view [--port <port>]',
      hint: 'bernard view --help',
    },
  ])('refuses `bernard $line` with a short page', ({ line, error, synopsis, hint }) => {
    const { status, stdout, stderr } = factory(...line.split(' '))
    expect(status).toBe(2)
    expect(stdout).toBe('')
    expect(stderr).toContain(error)
    expect(stderr).toContain(synopsis)
    expect(stderr).toContain(`Run \`${hint}\` for its guide.`)
    expect(stderr.split('\n').length).toBeLessThan(12)
  })

  it.each(['optimize', 'optimise'])('prints the synopses of the whole group for `bernard %s`', (word) => {
    const { stderr } = factory(word)
    for (const step of ['digest', 'scope', 'tickets']) {
      expect(stderr).toContain(`bernard optimise ${step} [-C <project>]`)
    }
  })

  it('prints no suggestion for `bernard optimise`, the head of a group', () => {
    expect(factory('optimise').stderr).not.toContain('Did you mean')
  })

  it.each(['--bogus', 'rnu --bogus'])('prints the error then the overview for `bernard %s`', (line) => {
    const { status, stdout, stderr } = factory(...line.split(' '))
    expect(status).toBe(2)
    expect(stdout).toBe('')
    expect(stderr).toMatch(/^✗ Unknown option '--bogus'[\s\S]*\n\nUsage: bernard <command> \[options\]/)
  })

  it('prints the overview after a command with no close name', () => {
    const { status, stdout, stderr } = factory('deploy')
    expect(status).toBe(2)
    expect(stdout).toBe('')
    expect(stderr).toMatch(/^✗ unknown command "deploy"\n\nUsage: bernard <command>/)
    expect(stderr).not.toContain('Did you mean')
  })

  it('prints the overview on stderr for a bare bernard with no terminal', () => {
    const { status, stdout, stderr } = factory()
    expect(status).toBe(2)
    expect(stdout).toBe('')
    expect(stderr).toMatch(/^Usage: bernard <command>/)
  })

  it('prints the guide of a command on stdout for --help', () => {
    const { status, stdout, stderr } = factory('run', '--help')
    expect(status).toBe(0)
    expect(stderr).toBe('')
    expect(stdout).toContain('bernard run [<slug|tracker key>]')
    expect(stdout).toContain('Options:')
    expect(stdout.replace(/\s+/g, ' ')).toContain('Refused when the feature has a record')
    expect(stdout).toContain('--forward <NAME>\n')
    expect(stdout).toContain("Forward that variable's value")
  })

  it('refuses --help after an unknown command, with exit 2', () => {
    const { status, stdout, stderr } = factory('rnu', '--help')
    expect(status).toBe(2)
    expect(stdout).toBe('')
    expect(stderr).toContain('unknown command "rnu"')
  })

  it('prints its version before anything else', () => {
    const { status, stdout, stderr } = factory('rnu', '--version', '--help')
    expect(status).toBe(0)
    expect(stdout).toBe(`${VERSION}\n`)
    expect(stderr).toBe('')
  })

  it('prints its version', () => {
    const { status, stdout } = factory('--version')
    expect(status).toBe(0)
    expect(stdout).toBe(`${VERSION}\n`)
  })

  it("prints the failed log of a check through the project's forge", () => {
    const cwd = gitlabProject()
    const state = join(cwd, 'state')
    installFake('glab', { bin: join(cwd, 'bin'), state })
    writeScenario(state, { logs: { '301': 'FAIL api.test.ts' } })
    const { status, stdout } = spawnSync(
      process.execPath,
      [bin, 'merge', '--cwd', cwd, '--failed-log', 'https://gitlab.example.test/g/p/-/jobs/301'],
      // biome-ignore lint/style/noProcessEnv: the fake runs on the machine's node
      { encoding: 'utf8', env: { ...process.env, PATH: `${join(cwd, 'bin')}:${process.env.PATH}`, FAKE_FORGE: state } },
    )
    expect(status).toBe(0)
    expect(stdout).toBe('FAIL api.test.ts')
  })

  it('starts an overlay with init', () => {
    const cwd = tempFolder('factory-bin-')
    const { status, stdout } = factory(
      'init',
      '--harness',
      'pi',
      '--forge',
      'azure-devops',
      '--name',
      'Acme',
      '--cwd',
      cwd,
    )
    expect(status).toBe(0)
    expect(stdout).toContain('✓ .factory/ written, /tmp/factory/ and /.factory/node_modules/ added to .gitignore')
    expect(existsSync(join(cwd, '.factory/factory.config.ts'))).toBe(true)
  })

  it('refuses to run a feature another live process drives, on stderr and with exit 1', () => {
    const cwd = project()
    mkdirSync(join(cwd, 'tmp/factory/locks'), { recursive: true })
    writeFileSync(join(cwd, 'tmp/factory/locks/invoices.lock'), JSON.stringify({ pid: process.pid, since: SINCE }))
    const { status, stderr } = factory('run', 'invoices', '--foreground', '--cwd', cwd)
    expect(status).toBe(1)
    expect(stderr).toContain(
      `✗ feature invoices is driven by process ${process.pid} since ${SINCE}: \`bernard attach invoices\` follows it, answer it from \`bernard status\` once it stalls`,
    )
    expect(readdirSync(join(cwd, 'tmp/factory'))).toEqual(['locks'])
  })
})
