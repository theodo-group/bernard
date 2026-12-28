import { writeFileSync } from 'node:fs'
import { join, relative } from 'node:path'
import { localConfigFile } from '#cli/config.ts'
import { exec } from '#cli/processes/process.ts'
import { install, installCommand } from '#cli/runners/missing-supervisor.ts'
import type { Supervisor } from '#cli/runners/supervisor.ts'
import type { Choose } from '#cli/terminal/pick.ts'

const LOCAL_FILE = '.factory/factory.local.ts'

const ATTACHED_LINE = "adapters: { runner: { type: 'local', supervisor: 'none' } }"

const LOCAL_CONFIG = `import { defineLocalConfig } from '@theodo/bernard/config'

export default defineLocalConfig({
  ${ATTACHED_LINE},
})
`

export interface SupervisorCheck {
  root: string
  env: Record<string, string | undefined>
  probe: () => Promise<boolean>
  choose: Choose | undefined
  say: (line: string) => void
  warn: (line: string) => void
}

export async function supervisorOnMachine(
  supervisor: Supervisor,
  check: SupervisorCheck & { fallback: Supervisor },
): Promise<Supervisor> {
  const { fallback } = check
  const name = supervisor.package
  if (name === undefined || (await check.probe())) {
    return supervisor
  }
  const { choose, say } = check
  const command = await installCommand(name, check.env)
  if (choose === undefined) {
    check.warn(attachedWarning(name, command))
    return fallback
  }
  for (;;) {
    const choice = await askToInstall(choose, { supervisor, command })
    if (choice === 'install' && command !== undefined) {
      await install(command, { env: check.env, say })
      if (await check.probe()) {
        return supervisor
      }
      say(`${name} is still not on this machine`)
      continue
    }
    if (choice === 'once') {
      return fallback
    }
    if (await stopAsking(check.root, { choose, say })) {
      return fallback
    }
  }
}

function attachedWarning(name: string, command: string | undefined): string {
  return `${name} is not on this machine: the steps run attached this time, and a stopped run runs them again. ${command === undefined ? `Install ${name}` : `\`${command}\` installs it`}, or \`${ATTACHED_LINE}\` in ${LOCAL_FILE} runs them attached without this warning`
}

function askToInstall(
  choose: Choose,
  { supervisor, command }: { supervisor: Supervisor; command: string | undefined },
) {
  return choose(
    `The runner's supervisor is ${supervisor.kind}, which this machine lacks: without it, each step runs attached to bernard, and a stopped run runs it again. Install ${supervisor.package}?`,
    [
      ...(command === undefined ? [] : [{ value: 'install' as const, label: 'Install it now', hint: command }]),
      { value: 'once' as const, label: 'No, run attached this time' },
      { value: 'never' as const, label: 'No, and stop asking', hint: `writes ${LOCAL_FILE}` },
    ],
  )
}

async function stopAsking(
  root: string,
  { choose, say }: { choose: Choose; say: (line: string) => void },
): Promise<boolean> {
  const existing = localConfigFile(join(root, '.factory'))
  if (existing !== undefined) {
    say(
      `${relative(root, existing)} exists, and bernard does not rewrite it: add supervisor: 'none' to its runner, as in ${ATTACHED_LINE}. The steps run attached this time`,
    )
    return true
  }
  const ignored = (await exec('git', { args: ['check-ignore', '-q', LOCAL_FILE], cwd: root })).code === 0
  const choice = await choose(
    [
      `bernard writes the config file ${LOCAL_FILE}, for this machine only, with:`,
      `  ${ATTACHED_LINE}`,
      ...(ignored ? [] : ['git does not ignore it yet: add factory.local.* to .gitignore.']),
      'Write it?',
    ].join('\n'),
    [
      { value: 'write' as const, label: `Yes, write ${LOCAL_FILE}` },
      { value: 'back' as const, label: 'No, back to the question' },
    ],
  )
  if (choice === 'back') {
    return false
  }
  writeFileSync(join(root, LOCAL_FILE), LOCAL_CONFIG)
  say(`${LOCAL_FILE} written: the steps run attached from now on`)
  return true
}
