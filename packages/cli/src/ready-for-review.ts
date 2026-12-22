import { existsSync } from 'node:fs'
import { join } from 'node:path'
import type { Description } from '@bernard/contracts/handoffs/describe'
import { type Concluded, conclude, type DeliveryOptions, readDescribeHandoff, type Tools } from './delivery.ts'
import { fetchOrigin, mergeBase, preflight, pushBranch, requireOnOrigin } from './delivery-git.ts'
import { callForge } from './forge-calls.ts'
import { TIMING, waitForChecks } from './green-checks.ts'
import { keepPullRequest } from './pull-request.ts'

/**
 * `bernard ready-for-review`: opens the branch's pull request against its base, or updates the open one, and waits
 * until it is ready for the team: its checks green and no conflict with its base, then out of draft (IDR steps-and-endings). It is the only writer of
 * the description, from the `description` of the latest handoff of `describe`, by its `kind`: a ticket's `title` and
 * `body`, or the feature's `featureTitle`, `featureCloses` and `featureSection`, so that no free text goes on the
 * command line. It merges
 * the base into the branch and pushes it first, and again once when the pull request conflicts with its base. It keeps
 * no state, so running it again is safe.
 *
 * Exit codes (IDR steps-and-endings): 0 ready · 1 with the class `conflict` or `uncommitted`, or `ci-red` with the failed checks ·
 * 75 blocked: the remote or the forge cannot be reached or refuses, no check is registered, none concludes or one
 * waits on an approval · 2 usage.
 */
export function readyForReview(options: DeliveryOptions): Promise<Concluded> {
  return conclude(options, drive)
}

function pullRequestOf(tools: Tools, description: Description): { title: string; body: string } {
  if (description.kind === 'ticket') {
    return { title: description.title, body: description.body }
  }
  const { cwd, plan } = tools.options
  const planLine = existsSync(join(cwd, plan)) ? `Plan: \`${plan}\`` : undefined
  const body = [planLine, description.featureCloses, description.featureSection].filter(Boolean).join('\n\n')
  return { title: description.featureTitle, body: `${body}\n` }
}

async function drive(tools: Tools) {
  const { base, forge, out, timing = TIMING } = tools.options
  const started = Date.now()
  const { title, body } = pullRequestOf(tools, readDescribeHandoff(tools).description)
  const branch = await preflight(tools)
  await mergeBase(tools, base)
  await pushBranch(tools, branch)
  const pr = await keepPullRequest(tools, { branch, title, body })
  await waitForChecks(
    {
      checks: () => forge.checks(pr),
      conflict: {
        read: () => forge.conflicts(pr),
        bringUpToDate: async () => {
          await fetchOrigin(tools)
          await requireOnOrigin(tools, base)
          await mergeBase(tools, base)
          await pushBranch(tools, branch)
        },
        message: `the pull request still conflicts with its base after the merge of origin/${base}: the base moved again, or the conflict is not in files`,
      },
    },
    { started, timing, out, showStderr: tools.showStderr, blocked: tools.blocked, failed: tools.failed },
  )
  if (pr.draft) {
    await callForge(tools, { promise: forge.markReady(pr), doing: `take the pull request ${pr.url} out of draft` })
    out(`took ${pr.url} out of draft`)
  }
}
