import type { ActionResult } from '@bernard/viewer/shared/actions'
import { CredentialsError } from '#cli/credentials/credentials.ts'
import { FeatureHeldError } from '#cli/processes/lock.ts'
import { LaunchDroppedError } from '#cli/run/launch.ts'
import { StrandedError } from '#cli/runners/missing-supervisor.ts'
import { MissingVariablesError } from '#cli/trackers/missing-variables.ts'

export class RefusedLaunch extends Error {
  readonly result: ActionResult

  constructor(result: ActionResult) {
    super('launch refused')
    this.result = result
  }
}

export function refusalResult(error: unknown, isRefusal: (error: unknown) => error is Error): ActionResult | undefined {
  if (error instanceof RefusedLaunch) {
    return error.result
  }
  if (error instanceof StrandedError) {
    return {
      refused: error.message,
      why: 'stranded',
      ...(error.install !== undefined && { install: error.install }),
    }
  }
  if (error instanceof FeatureHeldError) {
    return { refused: error.message, why: 'driven' }
  }
  if (error instanceof LaunchDroppedError) {
    return { refused: error.message, why: 'refused' }
  }
  if (error instanceof CredentialsError) {
    return {
      refused: `${error.message}; or restart \`bernard view\` at a terminal: it logs in as it starts`,
      why: 'refused',
    }
  }
  if (error instanceof MissingVariablesError) {
    return {
      refused: `${error.needed} in the environment of \`bernard view\`, then restart it`,
      why: 'refused',
      guide: error.guide,
    }
  }
  if (isRefusal(error)) {
    return { refused: error.message, why: 'refused' }
  }
  return undefined
}
