#!/usr/bin/env bash
# Shows what a ticket shares when it ends (ADR-0080): a ticket graph ends on `merge`, which shares its code, or on
# `report`, which shares what it learned, and only a feature ends on `ready-for-review`. `bernard pipeline` draws each
# graph of the app's `feature` pipeline, and the step that `DONE` follows names its ending. A copy of the app whose `api`
# graph ends on `ready-for-review` is refused at the load. Then the orchestrator's tests of a dependent, which starts
# from the feature's branch with the report of the ticket it depends on. Needs neither Coder nor a token.
# `replay.sh` then runs ticket 05, which reads the report of the spike 04, for real.
set -euo pipefail
source "$(dirname "${BASH_SOURCE[0]}")/../env.sh"
cd "$REPO_DIR"

bernard=(node "$REPO_DIR/packages/cli/src/bin.ts")
scratch="$(mktemp -d)"
trap 'rm -rf "$scratch"' EXIT

echo "==> bernard pipeline: the step DONE follows in each graph of the feature pipeline, which names its ending"
"${bernard[@]}" pipeline --cwd demo/app --pipeline feature >"$scratch/feature.md"
done_rows() {
  awk -v heading="$1" '$0 == heading { on = 1; next } on && /^###/ { exit } on' "$scratch/feature.md" |
    grep -E '^\| [^|]+ \| [^|]+ \| `DONE` \|' || true
}
for graph in '#### `api`' '#### `storage`' '#### `spike`' '### Downstream'; do
  rows="$(done_rows "$graph")"
  if [ -z "$rows" ]; then
    echo "$graph has no step that DONE follows" >&2
    exit 1
  fi
  if [ "$graph" != '### Downstream' ] && grep -q '^| `ready-for-review--publish`' <<<"$rows"; then
    echo "$graph is a ticket graph that ends on ready-for-review" >&2
    exit 1
  fi
  echo "    $graph: $rows"
done

echo "==> a copy of the app whose api graph ends on ready-for-review: the load refuses it"
cp -R demo/app/.factory "$scratch/"
node - "$scratch/.factory/pipelines.ts" <<'EDIT'
const { readFileSync, writeFileSync } = await import('node:fs')
const [file] = process.argv.slice(2)
const source = readFileSync(file, 'utf8')
const storage = source.indexOf('          storage: {')
const api = source
  .slice(0, storage)
  .replace("onPass: 'merge',", "onPass: 'ready-for-review',")
  .replace(
    "merge: { segment: 'merge', exits: { merged: 'DONE' } },",
    "'ready-for-review': { segment: 'ready-for-review', exits: { ready: 'DONE' } },",
  )
if (storage === -1 || !api.includes("segment: 'ready-for-review'")) {
  throw new Error(`${file}: no api graph ending on merge to edit`)
}
writeFileSync(file, api + source.slice(storage))
EDIT
sed -n '/^          api: {/,/^          },/p' "$scratch/.factory/pipelines.ts" | grep -n -E "onPass: 'ready-for-review'|segment: 'ready-for-review'"
if "${bernard[@]}" pipeline --cwd "$scratch" >"$scratch/refused.out" 2>&1; then
  echo "FAIL: the load accepted a ticket graph that ends on ready-for-review" >&2
  exit 1
fi
cat "$scratch/refused.out"
grep -qF '"ready-for-review" cannot end a ticket graph: follow it with a gate and "merge", or with "report"' "$scratch/refused.out"

echo "==> a dependent starts from the feature's branch, once its dependencies are DONE, with the report of each one that ends on report"
pnpm exec vitest run packages/orchestrator/test/dependents.test.ts -t 'report' --reporter verbose
