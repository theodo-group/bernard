import { quote } from '#cli/runners/shell.ts'
import { type Meter, TREE } from './meter.ts'

// Warning: footprint keeps each process's own peak, phys_footprint_peak, which a spike between two readings reaches:
// it is summed where footprint gives it, and the current footprint where it does not.
const FOOTPRINT_TOTAL = [
  'function bytes(n, u) { return n * (u == "GB" ? 1073741824 : u == "MB" ? 1048576 : u == "KB" ? 1024 : 1) }',
  'function flush() { sum += seen ? peak : now; seen = 0; now = 0; peak = 0 }',
  '/\\[[0-9]+\\]:.*Footprint:/ { flush(); for (i = 1; i < NF; i++) if ($i == "Footprint:") now = bytes($(i + 1), $(i + 2)) }',
  '$1 == "phys_footprint_peak:" { peak = bytes($2, $3); seen = 1 }',
  'END { flush(); printf "%.0f\\n", sum }',
].join('\n')

const ATTEMPT_PROCESSES = `ps -A -E -ww -o pid= -o command= 2>/dev/null | awk -v tag="BERNARD_ATTEMPT=$tag" 'index($0 " ", " " tag " ") { print $1 }'`

export const footprint: Meter = {
  method: 'footprint',
  platform: 'macos',
  probe: '[ "$(uname -s)" = Darwin ] && command -v footprint >/dev/null && command -v ps >/dev/null',
  reading: [
    `pids=$( { ${TREE}; ${ATTEMPT_PROCESSES}; } | sort -un )`,
    `for pid in $pids; do footprint "$pid" 2>/dev/null; done | awk ${quote(FOOTPRINT_TOTAL)}`,
  ].join('\n'),
}
