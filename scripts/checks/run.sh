#!/usr/bin/env bash
# Runs checks in parallel: a line that grows as each one ends, then the output of the red ones alone.
# Usage: scripts/checks/run.sh lint|check|commit [--base <ref>] [<name>…]   (default base: origin/main)
# `commit` is what the pre-commit hook runs: both groups, `site` and `viewer-texts` only when the commit can break them.
# Warning: macOS may run it with bash 3.2: no associative array, no `wait -n`.
set -uo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/../.." || exit 2
PATH="$PWD/node_modules/.bin:$PATH"

LINT=(biome shell file-size)
CHECK=(knip knip-baseline arrow-baseline test-places file-prefixes folder-size demos viewer-texts dependencies config-docs changelog image-pins records sync docs site)
SYNCED=(. fixtures/claude-code fixtures/pi fixtures/copilot fixtures/starters/github fixtures/starters/gitlab fixtures/starters/azure-devops)
BUDGET=10
QUIET=30

run() {
  case "$1" in
    biome) biome check --diagnostic-level=error ;;
    shell) scripts/lint-shell.sh ;;
    file-size | folder-size) node "scripts/checks/layout/$1.ts" "$since" ;;
    test-places | file-prefixes) node "scripts/checks/layout/$1.ts" ;;
    knip) both 'knip --production --include files,exports,types,dependencies,unlisted' \
      'knip -c knip.testing.json --workspace packages/testing --include files,exports,types' ;;
    knip-baseline) node scripts/checks/knip-baseline.ts "$since" ;;
    arrow-baseline) node scripts/checks/arrow-baseline.ts "$since" ;;
    sync) both "${SYNCED[@]/#/node packages/cli/src/bin.ts sync --check --cwd }" ;;
    docs) node packages/docs/diagrams/pipeline-page.ts --check && node packages/docs/diagrams/draw.ts --check &&
      node packages/docs/diagrams/check-guides.ts ;;
    site) pnpm --silent --filter @bernard/docs build && node packages/docs/diagrams/check-site.ts ;;
    *) node "scripts/checks/$1.ts" ;;
  esac
}

both() {
  local pids=() red=0 line pid
  for line in "$@"; do
    # shellcheck disable=SC2086 # each line is a command and its arguments
    $line &
    pids+=($!)
  done
  for pid in "${pids[@]}"; do
    wait "$pid" || red=1
  done
  return "$red"
}

# The site fails on a link to a file that is gone, whatever the file.
breaks_site() {
  grep -qE '^D|\.md$|^.[[:space:]](docs|packages/docs)/' <<<"$(git diff --cached --no-renames --name-status)"
}

breaks_viewer_texts() {
  ! git diff --cached --quiet -- packages/viewer scripts/checks/viewer-texts.ts scripts/checks/viewer-texts
}

fail() {
  echo "✗ $1" >&2
  exit 2
}

group="${1:-}"
case "$group" in
  lint) known=("${LINT[@]}") ;;
  check | commit) known=("${LINT[@]}" "${CHECK[@]}") ;;
  *) fail "usage: scripts/checks/run.sh lint|check|commit [--base <ref>] [<name>…]" ;;
esac
shift
base=origin/main
names=()
while [ $# -gt 0 ]; do
  case "$1" in
    --base)
      base="${2:-}"
      shift
      ;;
    *)
      [[ " ${known[*]} " == *" $1 "* ]] || fail "no check \`$1\` in: ${known[*]}"
      names+=("$1")
      ;;
  esac
  shift
done
if [ ${#names[@]} -eq 0 ]; then
  case "$group" in
    lint) names=("${LINT[@]}") ;;
    check) names=("${CHECK[@]}") ;;
    commit)
      for name in "${known[@]}"; do
        case "$name" in
          site) breaks_site || continue ;;
          viewer-texts) breaks_viewer_texts || continue ;;
        esac
        names+=("$name")
      done
      ;;
  esac
fi

# Warning: a git hook exports GIT_DIR and GIT_INDEX_FILE, relative to the root: a check that runs elsewhere would miss them.
# shellcheck disable=SC2046 # one variable per word
unset $(git rev-parse --local-env-vars)
since=''
if [[ " ${names[*]} " =~ \ (file-size|folder-size|knip-baseline|arrow-baseline)\  ]]; then
  since="$(git merge-base "$base" HEAD 2>/dev/null)" || fail "no history shared with ${base}: fetch it before comparing with it"
fi

out="$(mktemp -d)"
# shellcheck disable=SC2046 # one pid per word
trap 'kill $(jobs -p) 2>/dev/null; rm -rf "$out"' EXIT
printf '%s (%s):' "$group" "${#names[@]}"
for name in "${names[@]}"; do
  {
    run "$name" >"$out/$name.log" 2>&1
    echo "$?" >"$out/$name.part"
    mv "$out/$name.part" "$out/$name.exit"
  } &
done

waiting=("${names[@]}")
red=()
last=0
while [ ${#waiting[@]} -gt 0 ]; do
  sleep 0.1
  left=()
  for name in "${waiting[@]}"; do
    if [ ! -f "$out/$name.exit" ]; then
      left+=("$name")
      continue
    fi
    mark='✓'
    [ "$(cat "$out/$name.exit")" = 0 ] || { mark='✗' && red+=("$name"); }
    slowest="$name ${SECONDS}s"
    last=$SECONDS
    [ "$SECONDS" -lt 2 ] || mark="$mark ${SECONDS}s"
    printf ' %s %s' "$name" "$mark"
  done
  waiting=(${left[@]+"${left[@]}"})
  if [ ${#waiting[@]} -gt 0 ] && [ $((SECONDS - last)) -ge "$QUIET" ]; then
    printf ' (waiting: %s)' "${waiting[*]}"
    last=$SECONDS
  fi
done
printf '\n'
[ "$SECONDS" -le "$BUDGET" ] || echo "slow: $slowest (budget ${BUDGET}s)"

if [ ${#red[@]} -eq 0 ]; then
  echo "✓ ${#names[@]} passed in ${SECONDS}s"
  exit 0
fi
{
  echo "✗ ${#red[@]} of ${#names[@]} failed: ${red[*]}"
  for name in "${red[@]}"; do
    echo "--- $name"
    tail -c 8000 "$out/$name.log"
  done
} >&2
exit 1
