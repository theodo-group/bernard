import { type Concluded, conclude, type DeliveryOptions, type Tools } from './delivery.ts'
import { mergeBase, preflight } from './delivery-git.ts'

export function pull(options: DeliveryOptions): Promise<Concluded> {
  return conclude(options, drive)
}

async function drive(tools: Tools) {
  const { out } = tools.options
  const branch = await preflight(tools)
  const landed = `origin/${branch}`
  if ((await tools.git('rev-parse', '--verify', '--quiet', landed)).code !== 0) {
    out(`${branch} is not on origin: nothing to pull`)
    return
  }
  if ((await tools.git('merge-base', '--is-ancestor', landed, 'HEAD')).code === 0) {
    out(`${branch} is up to date with ${landed}`)
    return
  }
  await mergeBase(tools, branch)
  out(`merged ${landed}`)
}
