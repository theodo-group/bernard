import type { Launch, LaunchState } from '#viewer/shared/actions.ts'

const ORDER: LaunchState[] = ['checking', 'queued', 'hosting', 'spawning', 'booting', 'started']

export const stepsOf = (launch: Pick<Launch, 'at'>): LaunchState[] =>
  ORDER.filter((state) => (state !== 'queued' && state !== 'hosting') || launch.at[state] !== undefined)

export type Mark = 'done' | 'active' | 'failed' | 'todo'

export function markOf(step: LaunchState, { launch, refused }: { launch: Launch; refused: boolean }): Mark {
  const reached =
    launch.state === 'failed'
      ? ORDER.findLastIndex((state) => launch.at[state] !== undefined)
      : ORDER.indexOf(launch.state)
  const index = ORDER.indexOf(step)
  if (index < reached || (step === 'started' && launch.state === 'started')) {
    return 'done'
  }
  if (index > reached) {
    return 'todo'
  }
  return refused || launch.state === 'failed' ? 'failed' : 'active'
}

export const isTimed = (step: LaunchState, mark: Mark): boolean => step !== 'started' && mark !== 'todo'
