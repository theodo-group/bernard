import { ActorRef } from '@bernard/contracts/actor-ref'
import { exec } from '#cli/processes/process.ts'
import { RecordError } from '#cli/records/records.ts'
import type { Choose } from '#cli/terminal/pick.ts'
import type { Stranded } from './runner.ts'

const MANAGERS = [
  { tool: 'brew', install: (name: string) => `brew install ${name}` },
  { tool: 'apt-get', install: (name: string) => `sudo apt-get install -y ${name}` },
  { tool: 'dnf', install: (name: string) => `sudo dnf install -y ${name}` },
]

export async function installCommand(
  name: string,
  env: Record<string, string | undefined>,
): Promise<string | undefined> {
  for (const { tool, install } of MANAGERS) {
    const found = await exec('bash', { args: ['-c', `command -v ${tool}`], env }).catch(() => ({ code: 127 }))
    if (found.code === 0) {
      return install(name)
    }
  }
  return undefined
}

export async function install(
  command: string,
  { env, say }: { env: Record<string, string | undefined>; say: (line: string) => void },
): Promise<void> {
  say(`$ ${command}`)
  await exec('bash', { args: ['-c', command], inherit: true, env })
}

export class StrandedError extends RecordError {
  readonly install: string | undefined

  constructor(message: string, install: string | undefined) {
    super(message)
    this.install = install
  }
}

interface Stranding {
  feature: string
  restartAttached: boolean
  choose: Choose | undefined
  env: Record<string, string | undefined>
  say: (line: string) => void
  resume: string
  again: () => Promise<Stranded[]>
}

const describe = (stranded: Stranded[]) =>
  stranded
    .map(
      ({ step, attempt, package: name, ...owner }) =>
        `${ActorRef.of(owner).label}: ${step} #${attempt} ran in ${name}, which this machine lacks now`,
    )
    .join('\n')

function askToRejoin(
  choose: Choose,
  { stranded, name, command }: { stranded: Stranded[]; name: string; command: string | undefined },
) {
  return choose(`${describe(stranded)}: bernard can neither follow nor stop it.`, [
    ...(command === undefined
      ? []
      : [{ value: 'install' as const, label: `Install ${name} and rejoin the step`, hint: command }]),
    {
      value: 'restart' as const,
      label: 'Restart the step attached',
      hint: 'if the old one still runs, both write the working copy',
    },
    { value: 'cancel' as const, label: 'Cancel resuming', hint: 'nothing changes' },
  ])
}

export async function settleStranded(stranded: Stranded[], options: Stranding): Promise<void> {
  const [first] = stranded
  if (first === undefined || options.restartAttached) {
    return
  }
  const name = first.package
  const command = await installCommand(name, options.env)
  if (options.choose === undefined) {
    throw new StrandedError(
      `${describe(stranded)}: bernard can neither follow nor stop it. ${command === undefined ? `Install ${name}` : `Install it with \`${command}\``}, then resume to rejoin it, or \`${options.resume} --restart-attached\` restarts it attached: if it still runs, both write the working copy`,
      command,
    )
  }
  for (;;) {
    const choice = await askToRejoin(options.choose, { stranded, name, command })
    if (choice === 'restart') {
      return
    }
    if (choice === 'cancel') {
      throw new RecordError(`the resume of ${options.feature} was cancelled: nothing changed`)
    }
    if (command !== undefined) {
      await install(command, { env: options.env, say: options.say })
    }
    const left = await options.again()
    if (left.length === 0) {
      return
    }
    options.say(`${name} is still not on this machine`)
  }
}
