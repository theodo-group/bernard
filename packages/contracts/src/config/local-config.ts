import type { ModelsInput } from './config-input.ts'
import type { CoderRunnerInput, LocalRunnerInput } from './runner-input.ts'

/** The keys `.factory/factory.local.ts` may set, as paths: every other key of the config belongs to the team. */
export const LOCAL_CONFIG_KEYS = ['harness', 'models', 'adapters.runner'] as const

/**
 * `.factory/factory.local.ts`, as a developer writes it: the few keys one machine may override, merged over the team's
 * config. Git-ignored. A test keeps its keys equal to `LOCAL_CONFIG_KEYS`.
 */
export interface LocalConfigInput {
  /**
   * The harness `bernard run` and `bernard resume` start the sessions on, on this machine: the team's, or one that reads
   * the files rendered for it. The only such pair is `copilot` on a team's `claude-code`. `bernard sync` ignores it.
   * Default: the team's.
   */
  harness?: 'claude-code' | 'pi' | 'copilot' | undefined
  /**
   * The model of each tier, merged over the team's, for the sessions this machine starts. The agents `bernard sync`
   * writes keep the team's models.
   */
  models?: ModelsInput | undefined
  /** The adapters this machine overrides: only the runner. */
  adapters?:
    | {
        /**
         * Where `bernard run` runs the steps. A runner of the team's `type` merges over it, so it sets only what
         * differs; a runner of another `type` replaces it, and is complete.
         */
        runner?:
          | (Partial<CoderRunnerInput> & { type: 'coder' })
          | (Partial<LocalRunnerInput> & { type: 'local' })
          | undefined
      }
    | undefined
}

/** Typed helper for `.factory/factory.local.ts`. */
export function defineLocalConfig(config: LocalConfigInput): LocalConfigInput {
  return config
}
