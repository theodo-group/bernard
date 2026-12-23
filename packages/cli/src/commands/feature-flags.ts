import type { Cli, FeatureCommand } from './cli.ts'
import { usage } from './usage.ts'

export function checkFeatureFlags({ values }: Cli, command: FeatureCommand): void {
  if (values.out !== undefined) {
    usage(`bernard ${command} takes no --out: the project's telemetry keeps its runs, \`bernard view\` shows them`)
  }
  if (command === 'resume' && values.fresh) {
    usage('bernard resume carries the records on: --fresh belongs to bernard run')
  }
  if (command === 'run' && values.ticket !== undefined && !values.fresh) {
    usage(
      'bernard run takes --ticket with --fresh only: it starts that ticket afresh. bernard resume -t sends an event',
    )
  }
  if (command === 'resume' && values.pipeline !== undefined) {
    usage('bernard resume takes no --pipeline: the feature resumes on the pipeline its record names')
  }
  if (values.foreground && values.forward !== undefined) {
    usage(`bernard ${command} forwards no variable in the foreground: --forward belongs to a run session`)
  }
  if (command === 'run' && values['restart-attached']) {
    usage('bernard run takes no --restart-attached: it restarts a step a stopped run left, which bernard resume does')
  }
}
