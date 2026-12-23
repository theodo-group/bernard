import type { FactoryConfig } from '@bernard/contracts/config'
import { exec } from '#cli/processes/process.ts'
import type { RunHost, RunHostOptions } from '#cli/runners/run-host.ts'
import { tmuxRunHost } from '#cli/runners/tmux-run-host.ts'
import { processRunHost } from './process-run-host.ts'

type LocalSettings = Extract<NonNullable<FactoryConfig['adapters']['runner']>, { type: 'local' }>

export function localRunHost(
  { supervisor }: Pick<LocalSettings, 'supervisor'>,
  { root, bernard, env }: Pick<RunHostOptions, 'root' | 'bernard' | 'env'>,
): RunHost {
  if (supervisor === 'none') {
    return processRunHost({ root, bernard, env })
  }
  return tmuxRunHost({
    where: `the checkout ${root}`,
    shell: (script, options) => exec('bash', { args: ['-s'], ...options, stdin: script, cwd: root, env }),
    bernard,
    bin: [],
  })
}
