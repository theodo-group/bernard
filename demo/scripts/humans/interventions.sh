#!/usr/bin/env bash
# Shows the export of the human interventions on the records `replay.sh` left: `bernard interventions export`,
# from the package the replay installed in the app, writes them as CSV and as one HTML page, prints the CSV's rows, its
# first-pass rate and the use case × step table the HTML holds, then fails when the HTML holds a cost or a token. The
# records hold interventions after `replay.sh --gates`, then `replay.sh --resume --request-changes <feedback>` or
# `--retry`; `pnpm demo:viewer` shows the same figures on its project page, and its Export button downloads the same files.
set -euo pipefail
source "$(dirname "${BASH_SOURCE[0]}")/../env.sh"

app="$STATE_DIR/app"
bernard="$app/.factory/node_modules/.bin/bernard"
[ -x "$bernard" ] || { echo "✗ no replayed records: run demo/scripts/replay.sh first" >&2; exit 1; }
# The export reads the records with its own environment: a MongoDB records adapter needs its URI there.
if grep -q "records: { type: 'mongodb'" "$app/.factory/factory.config.ts"; then
  export BERNARD_RECORDS_MONGODB_URI="$MONGO_URI"
fi
out="$(mktemp -d)"
trap 'rm -rf "$out"' EXIT

echo "==> bernard interventions export --format csv --by week: one row per week, use case and step, then the first-pass rate"
"$bernard" interventions export -C "$app" --format csv --by week --output "$out/interventions.csv"
cat "$out/interventions.csv"
[ "$(head -1 "$out/interventions.csv")" = 'period,tracker_key,title,step,interventions' ] ||
  { echo "✗ the CSV does not start with its header" >&2; exit 1; }
grep -qx 'first_pass_rate,tickets_clean,tickets_delivered' "$out/interventions.csv" ||
  { echo "✗ the CSV holds no first-pass rate" >&2; exit 1; }

echo "==> bernard interventions export --format html: the use case × step table it holds"
"$bernard" interventions export -C "$app" --format html --output "$out/interventions.html"
node "$DEMO_DIR/scripts/humans/interventions-table.mjs" "$out/interventions.html"

echo "==> the HTML holds counts, rates, step ids, tracker keys and titles only"
if grep -Eio 'cost|token|usd|credit' "$out/interventions.html" | sort -u | grep .; then
  echo "✗ the HTML holds a cost or a token" >&2
  exit 1
fi
if grep -Eiq '<script|src=|href=' "$out/interventions.html"; then
  echo "✗ the HTML holds a script or a remote asset" >&2
  exit 1
fi
echo "✓ no cost, no token, no script and no remote asset in the HTML"
