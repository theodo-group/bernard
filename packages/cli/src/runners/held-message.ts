import type { FeatureName } from '@bernard/contracts/ids'
import { runSessionName } from './run-host.ts'

export function heldMessage(
  { where, feature, pid, since }: { where: string; feature: FeatureName; pid: number; since?: string | undefined },
  advice = '',
): string {
  return `feature ${feature} is driven by process ${pid}${since === undefined ? '' : ` since ${since}`} in run session ${runSessionName(feature)} of ${where}: \`bernard attach ${feature}\` follows it, answer it from \`bernard status\` once it stalls${advice}`
}
