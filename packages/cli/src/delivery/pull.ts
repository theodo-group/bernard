import { type Concluded, conclude, type DeliveryOptions, type Tools } from './delivery.ts'
import { fetchBranch, mergeBase, preflight } from './delivery-git.ts'

export function pull(options: DeliveryOptions): Promise<Concluded> {
  return conclude(options, drive)
}

async function drive(tools: Tools) {
  const { out } = tools.options
  const branch = await preflight(tools)
  const landed = await fetchBranch(tools, branch)
  if (landed === undefined) {
    out(`${branch} is not on origin: nothing to pull`)
    return
  }
  if ((await tools.git('merge-base', '--is-ancestor', landed.commit, 'HEAD')).code === 0) {
    out(`${branch} is up to date with origin/${branch}`)
    return
  }
  await mergeBase(tools, { of: landed, into: branch })
  out(`merged origin/${branch}`)
}
