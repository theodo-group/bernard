import { type Concluded, conclude, type DeliveryOptions, type Tools } from './delivery.ts'
import { fetchBase, headCommit, isLanded, isMerged, land, mergeBase, preflight, pushBranch } from './delivery-git.ts'
import { TIMING, waitForChecks } from './green-checks.ts'

/**
 * `bernard merge`: lands the branch on its merge target, the feature's branch or the base branch for a ticket
 * (ADR-0051), the base branch for a feature (IDR steps-and-endings). It merges the target into the branch, pushes it, waits for the
 * green checks a project's CI runs on a push, unless `adapters.forge.waitForPushChecks` is `false`, in which case it
 * reads no check at all, then lands the branch by a push that is never forced. When the target moved meanwhile, it
 * merges it again, pushes, waits for the checks of that new commit, and tries again. A branch already merged, or whose files are on the target already as after a squash merge, passes without a push, so the command keeps no state
 * and running it twice is safe.
 *
 * Exit codes (IDR steps-and-endings): 0 landed · 1 with the class `conflict` or `uncommitted`, or `ci-red` with the failed checks ·
 * 75 blocked: the remote or the forge cannot be reached, the push is refused, no check is registered or none concludes ·
 * 2 usage.
 */
export function merge(options: DeliveryOptions): Promise<Concluded> {
  return conclude(options, drive)
}

async function drive(tools: Tools) {
  const { base, forge, out, timing = TIMING, waitForPushChecks } = tools.options
  const started = Date.now()
  const branch = await preflight(tools)
  const target = await fetchBase(tools)
  if (await isMerged(tools, target)) {
    out(`${branch} is merged into ${base} already`)
    return
  }
  await mergeBase(tools, { of: target, into: branch })
  if (await isLanded(tools, target)) {
    out(`${branch} is landed on ${base} already, with the same files`)
    return
  }
  await pushBranch(tools, branch)
  const waitForPush = async (moved = 0) => {
    if (!waitForPushChecks) {
      return
    }
    const sha = await headCommit(tools)
    await waitForChecks(
      {
        checks: () => forge.commitChecks({ branch, sha }),
        noCheckHint:
          '. If the CI runs on pull requests only, set adapters.forge.waitForPushChecks to false in the config so merge lands without waiting for the checks of a push',
      },
      {
        started,
        timing,
        capSpentOn:
          moved > 0
            ? `${base} moved ${moved} time(s) while landing, and each landing retry waits on its checks within the same cap`
            : undefined,
        out,
        showStderr: tools.showStderr,
        blocked: tools.blocked,
        failed: tools.failed,
      },
    )
  }
  await waitForPush()
  await land(tools, { branch, merged: waitForPush })
}
