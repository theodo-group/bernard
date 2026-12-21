import { ConfigError } from '#cli/config.ts'

const GUIDE = 'docs/overlay/tracker.md'

/** A tracker whose variables the environment lacks: `needed` says which to set, and `guide` is the page that tells how. */
export class MissingVariablesError extends ConfigError {
  readonly needed: string
  readonly guide: string

  constructor({ tracker, variables, section }: { tracker: string; variables: string[]; section: string }) {
    const needed = `\`adapters.tracker\` is ${tracker}: set ${variables.join(', ').replace(/, ([^,]*)$/, ' and $1')}`
    super(`${needed} in the working copy's environment, or forward them with \`--forward <NAME>\``)
    this.needed = needed
    this.guide = `${GUIDE}#${section}`
  }
}
