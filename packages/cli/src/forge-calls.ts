import type { BranchName } from '@bernard/contracts/ids'
import { ForgeError, type PullRequest } from '#cli/forges/forge.ts'
import type { Tools } from './delivery.ts'

/** Calls the forge, and ends the command as blocked on its error: the forge could not read, or refused. */
export async function callForge<T>(
  tools: Tools,
  { promise, doing }: { promise: Promise<T>; doing: string },
): Promise<T> {
  try {
    return await promise
  } catch (error) {
    if (!(error instanceof ForgeError)) {
      throw error
    }
    tools.showStderr(error.message)
    return tools.blocked(
      error.kind === 'unknown'
        ? `the forge could not ${doing}, with the message above: check the forge tool's sign-in and the network`
        : `the forge refused to ${doing}, with the message above`,
    )
  }
}

export function findOpen(tools: Tools, of: BranchName): Promise<PullRequest | undefined> {
  return callForge(tools, {
    promise: tools.options.forge.findPullRequest(of),
    doing: `list the pull requests of ${of}`,
  })
}
