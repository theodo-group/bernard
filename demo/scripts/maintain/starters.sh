#!/usr/bin/env bash
# Shows the starter overlay of each forge (ADR-0027): runs `bernard init --forge <forge>` in a scratch project for
# each one, syncs it on the harness given (GitHub Copilot by default, IDR overlay-and-harness-rendering), and prints the forge its config sets,
# the pipelines it writes beside the config, the files it renders and the `ready-for-review` command step it takes from the core, the
# same on every forge. Needs neither Coder nor a token.
set -euo pipefail
source "$(dirname "${BASH_SOURCE[0]}")/../env.sh"

harness="${1:-copilot}"
bernard=(node "$REPO_DIR/packages/cli/src/bin.ts")
scratch="$(mktemp -d)"
trap 'rm -rf "$scratch"' EXIT

for forge in github gitlab azure-devops; do
  project="$scratch/$forge"
  mkdir -p "$project"
  echo "==> bernard init --harness $harness --forge $forge"
  "${bernard[@]}" init --cwd "$project" --harness "$harness" --forge "$forge" --name "Starter on $forge" >/dev/null
  "${bernard[@]}" sync --cwd "$project"
  echo "    its config sets:"
  grep -o "forge: {[^}]*}" "$project/.factory/factory.config.ts" | sed 's/^/      /'
  echo "    its pipelines, in .factory/pipelines.ts:"
  sed -n '/^      upstream: {/,/^      },/p' "$project/.factory/pipelines.ts" | sed 's/^/    /'
  echo "    rendered, as its lock lists:"
  jq -r '.files | keys[]' "$project/.factory/factory.lock.json" | sed 's/^/      /'
  echo "    takes the core's endings, whose command steps reach the forge through that adapter:"
  "${bernard[@]}" ready-for-review --help | sed -n '/^The command step/,/^$/p' | sed 's/^/      /'
done

echo "==> a mistyped command prints a few lines, not the whole usage"
for line in "rnu" "run --bogus"; do
  echo "    bernard $line"
  code=0
  # shellcheck disable=SC2086
  page="$("${bernard[@]}" $line 2>&1)" || code=$?
  echo "$page" | sed 's/^/      /'
  echo "      exit $code"
done
echo "    bernard run --help"
"${bernard[@]}" run --help | head -5 | sed 's/^/      /'
