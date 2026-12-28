import type { BranchName } from '@bernard/contracts/ids'
import type { PullRequest } from '#cli/forges/forge.ts'
import type { Tools } from './delivery.ts'
import { callForge, findOpen } from './forge-calls.ts'

/**
 * Opens the pull request of the branch against the base, or updates the open one: its base and its description, never
 * its title, which a human may have edited (IDR steps-and-endings).
 */
export async function keepPullRequest(
  tools: Tools,
  { branch, title, body }: { branch: BranchName; title: string; body: string },
): Promise<PullRequest> {
  const { base, forge, out } = tools.options
  const open = await findOpen(tools, branch)
  if (open !== undefined) {
    await callForge(tools, {
      promise: forge.updatePullRequest(open, { base, body }),
      doing: `update the pull request ${open.url}`,
    })
    out(`updated ${open.url}`)
    return open
  }
  const opened = await callForge(tools, {
    promise: forge.createPullRequest({ branch, base, title, body }),
    doing: `open the pull request of ${branch} (for instance it has no commit beyond ${base}, or another author holds a pull request from this branch)`,
  })
  out(`opened ${opened.url}`)
  return opened
}
