#!/usr/bin/env bash
# Shows that an overlay names the branches: a bare remote carries a forge's push rule as a `pre-receive` hook,
# which refuses every branch that does not start with `feat`, `fix`, `chore` or `bernard`, as GitLab's
# `^(feat|fix|chore|bernard)(/[a-zA-Z0-9._-]+)*$` does. The default ticket branch, `ticket/<feature>-<ticket>`, is
# refused; the one the app's overlay configures, `feat/<feature>.<ticket>`, is pushed. Needs neither Coder nor a token.
set -euo pipefail
source "$(dirname "${BASH_SOURCE[0]}")/../env.sh"
cd "$REPO_DIR"

work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT
remote="$work/origin.git"
git init -q --bare "$remote"
cat > "$remote/hooks/pre-receive" <<'HOOK'
#!/bin/sh
while read -r old new ref; do
  branch="${ref#refs/heads/}"
  if ! printf '%s\n' "$branch" | grep -Eq '^(feat|fix|chore|bernard)(/[a-zA-Z0-9._-]+)*$'; then
    echo "push rule: branch $branch refused" >&2
    exit 1
  fi
done
HOOK
chmod +x "$remote/hooks/pre-receive"

git init -q "$work/clone"
git -C "$work/clone" -c user.name=demo -c user.email=demo@example.com commit -q --allow-empty -m init
git -C "$work/clone" remote add origin "$remote"

echo "==> the names the app's overlay configures, read from demo/app/.factory/factory.config.ts"
grep -n "branches:" demo/app/.factory/factory.config.ts
configured="$(node --input-type=module -e "
import { loadConfig } from './packages/cli/src/config.ts'
import { branchNamingOf } from './packages/contracts/src/config/branch-naming.ts'
const config = await loadConfig(process.argv[1])
console.log(branchNamingOf(config.branches).ticketBranch('expense-reports', '01'))
" "$PWD/demo/app/.factory")"
default="$(node --input-type=module -e "
import { DEFAULT_BRANCH_NAMING } from './packages/contracts/src/config/branch-naming.ts'
console.log(DEFAULT_BRANCH_NAMING.ticketBranch('expense-reports', '01'))
")"
echo "default: $default · configured: $configured"

echo "==> the push of $default is refused by the push rule"
if git -C "$work/clone" push origin "HEAD:refs/heads/$default"; then
  echo "FAIL: $default was accepted" >&2
  exit 1
fi

echo "==> the push of $configured is accepted"
git -C "$work/clone" push origin "HEAD:refs/heads/$configured"
git --git-dir "$remote" rev-parse --verify -q "refs/heads/$configured" >/dev/null
