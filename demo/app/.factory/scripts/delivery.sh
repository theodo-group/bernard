#!/usr/bin/env bash
# The demo's stand-in for `bernard merge` and `bernard ready-for-review`, sourced by land.sh and publish.sh: the demo has no
# forge, so it plays the continuous integration itself, with `pnpm check` on the branch merged with its base. It reads
# BERNARD_REQUEST and BERNARD_HANDOFF_DIR and reports as the commands do (IDR steps-and-endings): exit 0 passed, 1 failed with the class
# `conflict`, `uncommitted` or `ci-red` (with the failed checks), 75 blocked, 2 usage; result.json only when it says something.
set -euo pipefail

conclude() {
  local code="$1" answer="${2:-}"
  if [ -n "$answer" ]; then
    printf '%s\n' "$answer" >"$BERNARD_HANDOFF_DIR/result.json"
  fi
  exit "$code"
}

usage() {
  echo "ERROR: $1" >&2
  conclude 2 "$(jq -nc --arg error "$1" '{error: $error}')"
}

blocked() {
  echo "blocked: $1" >&2
  conclude 75 "$(jq -nc --arg error "$1" '{error: $error}')"
}

failed() {
  echo "$1: $2" >&2
  conclude 1 "$(jq -nc --arg class "$1" --arg error "$2" '{failureClass: $class, error: $error}')"
}

if [ -z "${BERNARD_REQUEST:-}" ] || [ -z "${BERNARD_HANDOFF_DIR:-}" ]; then
  echo 'ERROR: BERNARD_REQUEST and BERNARD_HANDOFF_DIR are required' >&2
  exit 2
fi
base="$(jq -r '.baseBranch' "$BERNARD_REQUEST")"
branch="$(git symbolic-ref --short -q HEAD)" || usage 'refusing to deliver from a detached HEAD'
if [ "$branch" = "$base" ] || [ "$branch" = main ]; then
  usage "refusing to deliver from $branch"
fi

# Warning: the worktrees of the tickets in parallel share the refs of origin, and two fetches that update one collide: this
# one writes FETCH_HEAD only, which each worktree has to itself.
fetch_base() {
  git fetch --quiet --no-tags --refmap= origin "refs/heads/$base" || blocked "the fetch of $base from origin failed"
  base_commit="$(git rev-parse FETCH_HEAD)"
}

merge_base() {
  if git merge --no-edit -m "Merge remote-tracking branch 'origin/$base' into $branch" "$base_commit" >&2; then
    return
  fi
  local conflicts
  conflicts="$(git diff --name-only --diff-filter=U | tr '\n' ' ')"
  git merge --abort >&2 || blocked "merging origin/$base failed and the merge could not be aborted: run 'git merge --abort' by hand"
  [ -n "$conflicts" ] || blocked "merging origin/$base failed without a conflict"
  failed conflict "merging origin/$base conflicts in: ${conflicts}(already aborted)"
}

# Warning: a feature's workspace on Coder has no database (DATABASE_URL is empty there), so the tests cannot run: only the type check does.
play_ci() {
  local check='pnpm check'
  [ -n "${DATABASE_URL:-}" ] || check='pnpm lint'
  if ! $check >&2; then
    conclude 1 "$(jq -nc --arg check "$check" '{
      failureClass: "ci-red",
      error: ($check + " is red on the branch merged with its base"),
      handoff: {failedChecks: [{name: $check, state: "FAILURE", link: ""}]}
    }')"
  fi
}

push_branch() {
  git push --quiet -u origin "HEAD:refs/heads/$branch" || blocked "the push of $branch failed"
  echo "pushed $branch"
}

prepare() {
  if [ -n "$(git status --porcelain -- ':(top)')" ]; then
    failed uncommitted 'Uncommitted changes remain: commit them in atomic commits.'
  fi
  fetch_base
}
