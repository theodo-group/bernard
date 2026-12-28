import type { SupervisorKind } from '@bernard/contracts/config'
import type { Shell } from './shell.ts'

export interface SupervisedStep {
  name: string
  script: string
}

export const STARTED = 'started'

export interface Supervisor {
  kind: SupervisorKind
  package: string | undefined
  probe: string
  // Warning: a held start lasts as long as the attempt, a child of the run, and writes the line STARTED once it runs.
  held: boolean
  start: (step: SupervisedStep) => string
  running: (step: SupervisedStep) => string
  stop: (step: SupervisedStep) => string
  /** A script that succeeds while a step this supervisor detached from the run still runs in the working copy. */
  detachedRunning: string
  stopAll: (stepsFolder: string, keep: string[]) => string
}

export type Supervisors = Record<SupervisorKind, Supervisor>

const probeScript = (supervisor: Pick<Supervisor, 'probe'>) =>
  `if { ${supervisor.probe}\n}; then echo present; else echo absent; fi`

export async function supervisorPresent(
  shell: Shell,
  { supervisor, where, timeout }: { supervisor: Supervisor; where: string; timeout: number },
): Promise<boolean> {
  const probed = await shell(probeScript(supervisor), { timeout })
  if (probed.code !== 0) {
    throw new Error(
      `${supervisor.kind} cannot be looked for in ${where}: ${probed.timedOut ? 'timed out' : probed.stderr.trim()}`,
    )
  }
  return probed.stdout.trim() === 'present'
}
