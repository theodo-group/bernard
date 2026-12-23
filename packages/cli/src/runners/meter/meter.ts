import type { MachinePlatform } from '@bernard/contracts/record/usage'

// Warning: `reading` runs in the meter's own process, with `$root`, the launch script's pid, `$skip`, the meter's pid,
// and `$tag`, the value of BERNARD_ATTEMPT, set: it prints the memory of the attempt's processes, in bytes.
export interface Meter {
  method: string
  platform: MachinePlatform
  probe: string
  reading: string
}

// Warning: a parent pid the system gave again to another process may make a loop: no climb goes past 64 parents.
export const CLIMB = 'q = p; for (d = 0; d < 64 && (q in up) && q != root && q != skip; d++) q = up[q]'

const DESCENDANTS = `{ up[$1] = $2 } END { for (p in up) { ${CLIMB}; if (q == root && p != root) print p } }`

export const TREE = `ps -A -o pid= -o ppid= 2>/dev/null | awk -v root="$root" -v skip="$skip" '${DESCENDANTS}'`
