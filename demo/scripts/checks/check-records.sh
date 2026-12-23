#!/usr/bin/env bash
# The assertions of the records (ADR-0063) on a remote, a bare repository: `bernard/records` holds records, and no
# other branch, whatever the overlay names the feature's and the tickets' branches, holds a `.pipeline` path. With
# --mongodb, the records are in the `records` and `record_files` collections of a MongoDB container instead, listed
# through `docker exec mongosh`, and must not be empty.
# Usage: check-records.sh <remote git dir> [--mongodb <container> <database>].
set -euo pipefail
USAGE="usage: check-records.sh <remote git dir> [--mongodb <container> <database>]"
remote="${1:?$USAGE}"
records_branch=bernard/records
mongodb=false
if [ "${2:-}" = --mongodb ]; then
  mongodb=true
  container="${3:?$USAGE}"
  database="${4:?$USAGE}"
elif [ $# -gt 1 ]; then
  echo "$USAGE" >&2
  exit 2
fi

mongosh_eval() {
  docker exec "$container" mongosh --quiet --eval "const d = db.getSiblingDB('$database'); $1"
}

if [ "$mongodb" = true ]; then
  echo "==> the records in the collections of the database $database, in the container $container"
  lines="$(mongosh_eval "print(d.records.countDocuments())")" || { echo "FAIL: cannot read the records of $container" >&2; exit 1; }
  files="$(mongosh_eval "print(d.record_files.countDocuments())")" || { echo "FAIL: cannot read the records of $container" >&2; exit 1; }
  echo "records: $lines lines, record_files: $files files"
  mongosh_eval "d.record_files.find().sort({ feature: 1, ticket: 1, step: 1, attempt: 1 }).forEach((f) => print(f.path))"
  [ "$lines" -gt 0 ] 2>/dev/null || { echo "FAIL: the records collection is empty" >&2; exit 1; }
  [ "$files" -gt 0 ] 2>/dev/null || { echo "FAIL: the record_files collection is empty" >&2; exit 1; }
else
  echo "==> the records on $records_branch, on the app's remote"
  git --git-dir "$remote" rev-parse --verify -q "refs/heads/$records_branch" >/dev/null || { echo "FAIL: no $records_branch branch" >&2; exit 1; }
  tree="$(git --git-dir "$remote" ls-tree -r --name-only "$records_branch")"
  echo "$tree"
  grep -q '/\.pipeline/' <<<"$tree" || { echo "FAIL: $records_branch holds no record" >&2; exit 1; }
fi

echo "==> the code branches hold no record"
failed=0
inspected=0
for branch in $(git --git-dir "$remote" for-each-ref --format='%(refname:short)' refs/heads/); do
  [ "$branch" != "$records_branch" ] || continue
  inspected=$((inspected + 1))
  # Warning: never pipe into grep -q under pipefail: it exits on the first match and git dies of SIGPIPE.
  paths="$(git --git-dir "$remote" ls-tree -r --name-only "$branch")"
  if grep -qE '(^|/)\.pipeline/' <<<"$paths"; then
    echo "FAIL: $branch holds a .pipeline path" >&2
    failed=1
  else
    echo "$branch: code only"
  fi
done
[ "$inspected" -gt 0 ] || { echo "FAIL: no code branch to inspect" >&2; exit 1; }
exit "$failed"
