import type { Launch, LaunchState } from '#viewer/shared/actions.ts'

export const ORDER: LaunchState[] = ['checking', 'spawning', 'booting', 'started']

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
