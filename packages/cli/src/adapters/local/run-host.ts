import type { FactoryConfig } from '@bernard/contracts/config'
import { exec } from '#cli/processes/process.ts'
import type { RunHost, RunHostOptions } from '#cli/runners/run-host.ts'
import type { Supervisors } from '#cli/runners/supervisor.ts'
import { tmuxRunHost } from '#cli/runners/tmux-run-host.ts'
import { processRunHost } from './process-run-host.ts'
import { probe } from './supervisor-here.ts'

type LocalSettings = Extract<NonNullable<FactoryConfig['adapters']['runner']>, { type: 'local' }>

export async function localRunHost(
  { supervisor }: Pick<LocalSettings, 'supervisor'>,
  { root, bernard, env, supervisors }: Pick<RunHostOptions, 'root' | 'bernard' | 'env'> & { supervisors: Supervisors },
): Promise<RunHost> {
  // Warning: a tmux this machine lacks puts the run in a process of its own, as its steps run attached then.
  if (supervisor === 'none' || !(await probe(supervisors[supervisor], { root, env }))) {
    return processRunHost({ root, bernard, env })
  }
  return tmuxRunHost({
    where: `the checkout ${root}`,
    shell: (script, options) => exec('bash', { args: ['-s'], ...options, stdin: script, cwd: root, env }),
    bernard,
    bin: [],
  })
}
