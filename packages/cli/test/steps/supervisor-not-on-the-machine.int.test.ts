import { execFileSync } from 'node:child_process'
import { chmodSync, existsSync, mkdirSync, readFileSync, symlinkSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { ActorId } from '@bernard/contracts/actor-id'
import { FeatureName, StepId, TicketId } from '@bernard/contracts/ids'
import { AttemptRef } from '@bernard/contracts/step/attempt-ref'
import { tempFolder } from '@bernard/testing/temp-folder'
import { describe, expect, it } from 'vitest'
import { supervisorOnMachine } from '#cli/adapters/local/missing-supervisor.ts'
import { loadConfig } from '#cli/config.ts'
import { StrandedError, settleStranded } from '#cli/runners/missing-supervisor.ts'
import type { Stranded } from '#cli/runners/runner.ts'
import type { Choose } from '#cli/terminal/pick.ts'
import { SUPERVISORS } from '#cli-test/helpers/machine/supervisors.ts'

const ATTACHED_LINE = "adapters: { runner: { type: 'local', supervisor: 'none' } }"

const TEAM_CONFIG = `export default {
  harness: 'claude-code',
  project: { name: 'Acme' },
  adapters: { forge: { type: 'github' }, runner: { type: 'local', supervisor: 'tmux' } },
}
`

function machine(brew = true) {
  const root = tempFolder('bernard-missing-supervisor-')
  execFileSync('git', ['init', '-q'], { cwd: root })
  mkdirSync(join(root, '.factory'))
  const bin = join(root, 'bin')
  mkdirSync(bin)
  for (const tool of ['bash', 'git']) {
    symlinkSync(execFileSync('bash', ['-c', `command -v ${tool}`], { encoding: 'utf8' }).trim(), join(bin, tool))
  }
  if (brew) {
    writeFileSync(join(bin, 'brew'), `#!/bin/sh\necho "$@" > ${join(root, 'installed')}\n`)
    chmodSync(join(bin, 'brew'), 0o755)
  }
  const said: string[] = []
  return {
    root,
    env: { PATH: bin },
    installed: () => existsSync(join(root, 'installed')),
    said,
    say: (line: string) => said.push(line),
  }
}

function scripted(...answers: string[]) {
  const asked: { message: string; choices: string[] }[] = []
  const choose: Choose = async (message, choices) => {
    asked.push({ message, choices: choices.map(({ label }) => label) })
    const next = answers.shift()
    const answer = choices.find(({ value }) => value === next)
    if (answer === undefined) {
      throw new Error(`no scripted answer to: ${message}`)
    }
    return answer.value
  }
  return { choose, asked }
}

describe.concurrent('a supervisor this machine lacks, as a run starts', () => {
  it('installs it, at a terminal, then runs the steps under it', async () => {
    const at = machine()
    const { choose, asked } = scripted('install')

    const chosen = await supervisorOnMachine(SUPERVISORS.tmux, {
      fallback: SUPERVISORS.none,
      ...at,
      probe: async () => at.installed(),
      choose,
      warn: at.say,
    })

    expect(chosen.kind).toBe('tmux')
    expect(asked[0]?.choices).toEqual(['Install it now', 'No, run attached this time', 'No, and stop asking'])
    expect(at.said).toEqual(['$ brew install tmux'])
  })

  it('runs the steps attached this time, at a terminal, writing nothing', async () => {
    const at = machine()
    const { choose } = scripted('once')

    const chosen = await supervisorOnMachine(SUPERVISORS.tmux, {
      fallback: SUPERVISORS.none,
      ...at,
      probe: async () => false,
      choose,
      warn: at.say,
    })

    expect(chosen.kind).toBe('none')
    expect(existsSync(join(at.root, '.factory/factory.local.ts'))).toBe(false)
  })

  it('writes the local config that stops the question, once confirmed, showing the line it writes', async () => {
    const at = machine()
    writeFileSync(join(at.root, '.factory/factory.config.ts'), TEAM_CONFIG)
    const { choose, asked } = scripted('never', 'write')

    const chosen = await supervisorOnMachine(SUPERVISORS.tmux, {
      fallback: SUPERVISORS.none,
      ...at,
      probe: async () => false,
      choose,
      warn: at.say,
    })

    expect(chosen.kind).toBe('none')
    expect(asked[1]?.message).toContain('bernard writes the config file .factory/factory.local.ts')
    expect(asked[1]?.message).toContain(ATTACHED_LINE)
    expect(asked[1]?.message).toContain('git does not ignore it yet: add factory.local.* to .gitignore.')
    expect((await loadConfig(join(at.root, '.factory'))).adapters.runner).toMatchObject({
      type: 'local',
      supervisor: 'none',
    })
  })

  it('says nothing of .gitignore when git ignores the local config already', async () => {
    const at = machine()
    writeFileSync(join(at.root, '.gitignore'), 'factory.local.*\n')
    const { choose, asked } = scripted('never', 'write')

    await supervisorOnMachine(SUPERVISORS.tmux, {
      fallback: SUPERVISORS.none,
      ...at,
      probe: async () => false,
      choose,
      warn: at.say,
    })

    expect(asked[1]?.message).toContain('bernard writes the config file .factory/factory.local.ts')
    expect(asked[1]?.message).not.toContain('git does not ignore it')
  })

  it('asks again when the install leaves it missing', async () => {
    const at = machine()
    const { choose, asked } = scripted('install', 'once')

    const chosen = await supervisorOnMachine(SUPERVISORS.tmux, {
      fallback: SUPERVISORS.none,
      ...at,
      probe: async () => false,
      choose,
      warn: at.say,
    })

    expect(chosen.kind).toBe('none')
    expect(at.said).toEqual(['$ brew install tmux', 'tmux is still not on this machine'])
    expect(asked).toHaveLength(2)
    expect(asked[1]?.message).toBe(asked[0]?.message)
  })

  it('asks again when the config file is not confirmed', async () => {
    const at = machine()
    const { choose, asked } = scripted('never', 'back', 'once')

    await supervisorOnMachine(SUPERVISORS.tmux, {
      fallback: SUPERVISORS.none,
      ...at,
      probe: async () => false,
      choose,
      warn: at.say,
    })

    expect(asked).toHaveLength(3)
    expect(asked[2]?.message).toBe(asked[0]?.message)
    expect(existsSync(join(at.root, '.factory/factory.local.ts'))).toBe(false)
  })

  it('leaves a local config the developer wrote as it is, saying what to add', async () => {
    const at = machine()
    writeFileSync(join(at.root, '.factory/factory.local.ts'), 'export default {}\n')
    const { choose } = scripted('never')

    await supervisorOnMachine(SUPERVISORS.tmux, {
      fallback: SUPERVISORS.none,
      ...at,
      probe: async () => false,
      choose,
      warn: at.say,
    })

    expect(readFileSync(join(at.root, '.factory/factory.local.ts'), 'utf8')).toBe('export default {}\n')
    expect(at.said[0]).toContain("add supervisor: 'none' to its runner")
  })

  it('offers no install where it finds no package manager', async () => {
    const at = machine(false)
    const { choose, asked } = scripted('once')

    await supervisorOnMachine(SUPERVISORS.tmux, {
      fallback: SUPERVISORS.none,
      ...at,
      probe: async () => false,
      choose,
      warn: at.say,
    })

    expect(asked[0]?.choices).toEqual(['No, run attached this time', 'No, and stop asking'])
  })

  it('runs the steps attached without a terminal, with a warning that names the install and the config line', async () => {
    const at = machine()
    const warned: string[] = []

    const chosen = await supervisorOnMachine(SUPERVISORS.tmux, {
      fallback: SUPERVISORS.none,
      ...at,
      probe: async () => false,
      choose: undefined,
      warn: (line) => warned.push(line),
    })

    expect(chosen.kind).toBe('none')
    expect(warned).toEqual([expect.stringContaining('`brew install tmux` installs it')])
    expect(warned[0]).toContain(ATTACHED_LINE)
  })

  it('runs the steps attached without a terminal, with a warning to install it where it finds no package manager', async () => {
    const at = machine(false)
    const warned: string[] = []

    const chosen = await supervisorOnMachine(SUPERVISORS.tmux, {
      fallback: SUPERVISORS.none,
      ...at,
      probe: async () => false,
      choose: undefined,
      warn: (line) => warned.push(line),
    })

    expect(chosen.kind).toBe('none')
    expect(warned).toEqual([expect.stringContaining('Install tmux, or `')])
  })
})

describe.concurrent('a step a stopped run left under a supervisor this machine lacks now', () => {
  const stranded: Stranded = {
    ref: new AttemptRef(ActorId.forTicket(FeatureName.parse('invoices'), TicketId.parse('01')), {
      step: StepId.parse('build'),
      attempt: 1,
    }),
    package: 'tmux',
  }
  const options = (
    at: ReturnType<typeof machine>,
    { choose, again = async () => [stranded] }: { choose: Choose | undefined; again?: () => Promise<Stranded[]> },
  ) => ({
    feature: 'invoices',
    restartAttached: false,
    choose,
    env: at.env,
    say: at.say,
    resume: 'bernard resume invoices',
    again,
  })

  it('offers to install tmux and rejoin, to restart attached, or to cancel', async () => {
    const at = machine()
    const { choose, asked } = scripted('restart')

    await settleStranded([stranded], options(at, { choose }))

    expect(asked[0]?.message).toContain('ticket 01: build #1 ran in tmux, which this machine lacks now')
    expect(asked[0]?.choices).toEqual([
      'Install tmux and rejoin the step',
      'Restart the step attached',
      'Cancel resuming',
    ])
  })

  it('offers no install of a stranded step where it finds no package manager', async () => {
    const at = machine(false)
    const { choose, asked } = scripted('restart')

    await settleStranded([stranded], options(at, { choose }))

    expect(asked[0]?.choices).toEqual(['Restart the step attached', 'Cancel resuming'])
    expect(at.said).toEqual([])
  })

  it('goes on once tmux is installed and the step is no longer stranded', async () => {
    const at = machine()
    const { choose, asked } = scripted('install')
    let checked = 0

    await settleStranded(
      [stranded],
      options(at, {
        choose,
        again: async () => {
          checked += 1
          return at.installed() ? [] : [stranded]
        },
      }),
    )

    expect(asked).toHaveLength(1)
    expect(at.said).toEqual(['$ brew install tmux'])
    expect(checked).toBe(1)
  })

  it('asks again when the install leaves the step stranded', async () => {
    const at = machine()
    const { choose, asked } = scripted('install', 'restart')

    await settleStranded([stranded], options(at, { choose }))

    expect(at.said).toEqual(['$ brew install tmux', 'tmux is still not on this machine'])
    expect(asked).toHaveLength(2)
    expect(asked[1]?.message).toBe(asked[0]?.message)
  })

  it('changes nothing when the resume is cancelled', async () => {
    const at = machine()
    const { choose } = scripted('cancel')

    await expect(settleStranded([stranded], options(at, { choose }))).rejects.toThrow(
      'the resume of invoices was cancelled: nothing changed',
    )
  })

  it('refuses without a terminal, naming the install and --restart-attached', async () => {
    const at = machine()

    const refused = settleStranded([stranded], options(at, { choose: undefined }))

    await expect(refused).rejects.toBeInstanceOf(StrandedError)
    await expect(refused).rejects.toMatchObject({
      install: 'brew install tmux',
      message: expect.stringContaining('`bernard resume invoices --restart-attached` restarts it attached'),
    })
  })

  it('refuses without a terminal, saying to install tmux, where it finds no package manager', async () => {
    const at = machine(false)

    const refused = settleStranded([stranded], options(at, { choose: undefined }))

    await expect(refused).rejects.toBeInstanceOf(StrandedError)
    await expect(refused).rejects.toMatchObject({
      install: undefined,
      message: expect.stringContaining('Install tmux, then resume to rejoin it'),
    })
  })

  it('goes on when --restart-attached chose already', async () => {
    const at = machine()

    await expect(
      settleStranded([stranded], { ...options(at, { choose: undefined }), restartAttached: true }),
    ).resolves.toBeUndefined()
  })
})
