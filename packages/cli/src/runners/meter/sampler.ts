import type { Meter } from './meter.ts'

const SAMPLE_EVERY = 2

const chosen = (meters: readonly Meter[]) => [
  ...meters.map((meter, index) => `reading_${index}() {\n${meter.reading}\n}`),
  ...meters.map(
    (meter, index) =>
      `${index === 0 ? 'if' : 'elif'} { ${meter.probe}\n} >/dev/null 2>&1; then method=${meter.method}; reading=reading_${index}`,
  ),
  meters.length === 0 ? 'exit 0' : 'else exit 0; fi',
]

export const samplerScript = (meters: readonly Meter[]) =>
  [
    'set +e',
    'root=$1 tag=$2 folder=$3 mode=$4 skip=$$',
    ...chosen(meters),
    'printf \'%s\\n\' "$method" > "$folder/usage.method.tmp" && mv -f "$folder/usage.method.tmp" "$folder/usage.method"',
    'peak=$(cat "$folder/usage.peak" 2>/dev/null)',
    "case $peak in '' | *[!0-9]*) peak=0 ;; esac",
    'sample() {',
    '  now=$($reading 2>/dev/null)',
    "  case $now in '' | *[!0-9]*) return ;; esac",
    '  [ "$now" -gt "$peak" ] || return',
    '  peak=$now',
    '  printf \'%s\\n\' "$peak" > "$folder/usage.peak.tmp" && mv -f "$folder/usage.peak.tmp" "$folder/usage.peak"',
    '}',
    'if [ "$mode" = once ]; then sample; exit 0; fi',
    'nap=',
    'trap \'[ -n "$nap" ] && kill "$nap" 2>/dev/null; exit 0\' TERM',
    'while :; do',
    '  sample',
    `  sleep ${SAMPLE_EVERY} & nap=$!`,
    '  wait "$nap"',
    '  nap=',
    'done',
  ].join('\n')
