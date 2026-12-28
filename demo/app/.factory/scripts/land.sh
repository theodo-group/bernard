#!/usr/bin/env bash
# The demo's `bernard merge`: lands the branch on its merge target, by a push that is never forced (IDR steps-and-endings).
# shellcheck disable=SC2154
set -euo pipefail
# shellcheck source=/dev/null
source "$(dirname "${BASH_SOURCE[0]}")/delivery.sh"

prepare
if git merge-base --is-ancestor HEAD "$base_commit"; then
  echo "$branch is merged into $base already"
  exit 0
fi
for _ in 1 2 3 4 5; do
  merge_base
  play_ci
  push_branch
  if landed="$(git push --quiet origin "HEAD:refs/heads/$base" 2>&1)"; then
    echo "landed on $base"
    exit 0
  fi
  case "$landed" in
    *non-fast-forward* | *'fetch first'* | *'cannot lock ref'* | *'failed to update ref'*) fetch_base ;;
    *)
      echo "$landed" >&2
      blocked "the push of $branch to $base was refused, with the message above"
      ;;
  esac
done
blocked "$base moved 5 times while landing $branch"
