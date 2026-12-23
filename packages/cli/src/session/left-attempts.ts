import { ActorId } from '@bernard/contracts/actor-id'
import type { FeatureView } from '@bernard/orchestrator/status/status'
import { resumeCommand } from '#cli/answers/resume-command.ts'
import { actorsOf } from '#cli/answers/waits.ts'
import type { Project } from '#cli/project.ts'
import type { RunOptions } from '#cli/run/run.ts'
import { settleStranded } from '#cli/runners/missing-supervisor.ts'
import type { LeftAttempt } from '#cli/runners/runner.ts'

export async function settleLeftAttempts(
  options: Pick<RunOptions, 'feature' | 'findStranded' | 'choose' | 'restartAttached' | 'env' | 'resumeFlags'>,
  { project: { root, config }, view, say }: { project: Project; view: FeatureView; say: (line: string) => void },
): Promise<boolean> {
  const checkout = { root, scratch: config.paths.scratch, env: options.env }
  const find = () => options.findStranded(config.adapters.runner, { checkout, attempts: leftAttempts(view) })
  const stranded = await find()
  if (stranded.length === 0) {
    return false
  }
  await settleStranded(stranded, {
    feature: view.feature,
    restartAttached: options.restartAttached === true,
    choose: options.choose,
    env: options.env,
    say,
    resume: resumeCommand({ actorId: new ActorId(view.feature), flags: options.resumeFlags }),
    again: find,
  })
  return (await find()).length > 0
}

export function leftAttempts(view: FeatureView): LeftAttempt[] {
  return actorsOf(view).flatMap(({ actorId, actor }) =>
    actor.state === 'left' ? [{ actorId, step: actor.step, attempt: actor.attempt }] : [],
  )
}
