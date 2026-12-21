import { type Meter, TREE } from './meter.ts'

const ATTEMPT_PROCESSES = 'grep -lsxzF "BERNARD_ATTEMPT=$tag" /proc/[0-9]*/environ | cut -d/ -f3'

export const pssSmaps: Meter = {
  method: 'pss-smaps',
  platform: 'linux',
  probe: '[ -r /proc/self/smaps_rollup ] && command -v ps >/dev/null && command -v awk >/dev/null',
  reading: [
    `pids=$( { ${TREE}; ${ATTEMPT_PROCESSES}; } | sort -un )`,
    `for pid in $pids; do cat "/proc/$pid/smaps_rollup" 2>/dev/null; done | awk '$1 == "Pss:" { kb += $2 } END { printf "%.0f\\n", kb * 1024 }'`,
  ].join('\n'),
}
