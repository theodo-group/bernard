import { existsSync } from 'node:fs'
import type { AttemptRef } from '@bernard/contracts/step/attempt-ref'
import { exec } from '#cli/processes/process.ts'
import type { RunnerSetup, Stranded } from '#cli/runners/runner.ts'
import { foundAttempt } from '#cli/runners/supervised-attempt.ts'
import type { Supervisor, Supervisors } from '#cli/runners/supervisor.ts'
import { supervisorOnMachine } from './missing-supervisor.ts'
import { sessionEnv } from './session-env.ts'
import { worktreeOf } from './worktrees.ts'

export const probe = async (
  supervisor: Supervisor,
  { root, env }: { root: string; env: Record<string, string | undefined> },
) =>
  (
    await exec('bash', { args: ['-c', supervisor.probe], cwd: root, env: sessionEnv(env, { root }) }).catch(() => ({
      code: 127,
    }))
  ).code === 0

export const supervisorHere = (
  wanted: Supervisor,
  {
    root,
    env,
    setup,
    supervisors,
    warn,
  }: {
    root: string
    env: Record<string, string | undefined>
    setup: Pick<RunnerSetup, 'choose' | 'say'>
    supervisors: Supervisors
    warn: (line: string) => void
  },
) =>
  supervisorOnMachine(wanted, {
    fallback: supervisors.none,
    root,
    env,
    probe: () => probe(wanted, { root, env }),
    choose: setup.choose,
    say: setup.say,
    warn,
  })

export async function strandedAttempts(
  {
    checkout: { root, scratch, env },
    attempts,
  }: {
    checkout: { root: string; scratch: string; env: Record<string, string | undefined> }
    attempts: AttemptRef[]
  },
  supervisors: Supervisors,
): Promise<Stranded[]> {
  const stranded: Stranded[] = []
  for (const ref of attempts) {
    const folder = worktreeOf({ root, scratch }, ref.actorId)
    if (!existsSync(folder)) {
      continue
    }
    const found = await foundAttempt(
      (script, options) =>
        exec('bash', { args: ['-s'], ...options, stdin: script, cwd: folder, env: sessionEnv(env, { root }) }),
      { scratch, ref },
    )
    if (found === undefined || found.ended) {
      continue
    }
    const supervisor = supervisors[found.supervisor]
    if (supervisor.package !== undefined && !(await probe(supervisor, { root, env }))) {
      stranded.push({ ref, package: supervisor.package })
    }
  }
  return stranded
}
