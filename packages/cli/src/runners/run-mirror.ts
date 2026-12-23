import type { FactoryConfig } from '@bernard/contracts/config'

/** The failure of each feature workspace of a pass, or undefined for one that was copied. A workspace that is not to be copied yet is left out. */
export type MirrorRuns = (
  config: FactoryConfig,
  options: {
    root: string
    env: Record<string, string | undefined>
    into: string
    signal: AbortSignal
    timeout?: number
    killGrace?: number
  },
) => Promise<Map<string, string | undefined>>

type PrepareMirror = (options: {
  env: Record<string, string | undefined>
  say: (line: string) => void
}) => Promise<void>

interface RunMirror {
  mirror: MirrorRuns
  from: string
  prepare?: PrepareMirror
}

export type FindRunMirror = (runner: FactoryConfig['adapters']['runner']) => RunMirror | undefined

export const MIRROR_EVERY_MS = 2000

export function followMirror(
  { mirror, prepare }: Pick<RunMirror, 'mirror' | 'prepare'>,
  options: Omit<Parameters<MirrorRuns>[1], 'signal'> & {
    config: FactoryConfig
    warn: (line: string) => void
    say: (line: string) => void
  },
): () => void {
  const { config, warn, say, ...pass } = options
  const aborter = new AbortController()
  const failures = new Map<string, string>()
  let passFailure: string | undefined
  let timer: NodeJS.Timeout | undefined
  const settleWorkspaces = (outcomes: Map<string, string | undefined>) => {
    for (const name of [...failures.keys()].filter((name) => !outcomes.has(name))) {
      failures.delete(name)
    }
    for (const [name, failure] of outcomes) {
      const before = failures.get(name)
      if (failure === undefined && before !== undefined) {
        say(`workspace ${name}'s runs are copied again`)
        failures.delete(name)
      } else if (failure !== undefined && failure !== before) {
        warn(failure)
        failures.set(name, failure)
      }
    }
  }
  const once = async () => {
    try {
      const outcomes = await mirror(config, { ...pass, signal: aborter.signal })
      if (passFailure !== undefined) {
        say('the runs of the feature working copies are copied again')
        passFailure = undefined
      }
      settleWorkspaces(outcomes)
    } catch (error) {
      const message = `the runs of the feature working copies are not copied: ${error instanceof Error ? error.message : String(error)}`
      if (message !== passFailure) {
        warn(message)
      }
      passFailure = message
    }
  }
  const next = () => {
    if (!aborter.signal.aborted) {
      timer = setTimeout(() => void once().then(next), MIRROR_EVERY_MS).unref()
    }
  }
  const prepared = async (prepare: PrepareMirror) => {
    try {
      await prepare({ env: pass.env, say })
    } catch (error) {
      warn(error instanceof Error ? error.message : String(error))
    }
  }
  void (prepare === undefined ? once() : prepared(prepare).then(once)).then(next)
  return () => {
    aborter.abort()
    clearTimeout(timer)
  }
}
