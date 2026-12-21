#!/usr/bin/env bash
# The app's setup on the local runner, run in each worktree before its first step of a run: installs the
# dependencies, and gives the worktree a database of its own on the demo's shared Postgres, named after it.
# The runner copied the checkout's `.env` into the new worktree; this points its `DATABASE_URL` at the worktree's
# database. Safe to run again: a resumed run does, and the database comes back if Postgres was restarted.
set -euo pipefail
source "$(dirname "${BASH_SOURCE[0]}")/env.sh"

pnpm install --frozen-lockfile --reporter=silent
database="$(basename "$PWD")"
[ -s .env ] || { echo "no .env: the runner copies the checkout's into each new worktree" >&2; exit 1; }
url="$(sed -n 's/^DATABASE_URL=//p' .env)"
# A copy that still names the checkout's database is a new worktree's: its database starts empty, whatever an
# earlier run left in it, such as the one `bernard run --fresh` started again.
[ "${url##*/}" = "$database" ] || docker exec "$LOCAL_PG" dropdb -U app --if-exists -- "$database"
# The name goes to psql as a variable, which quotes it, never into the SQL text.
exists="$(echo "SELECT 1 FROM pg_database WHERE datname = :'database'" |
  docker exec -i "$LOCAL_PG" psql -U app -d postgres -v database="$database" -tA)"
[ "$exists" = 1 ] || docker exec "$LOCAL_PG" createdb -U app -- "$database"
# Written in place, so the file keeps the mode of the checkout's.
env="$(sed "s#^DATABASE_URL=.*#DATABASE_URL=${url%/*}/$database#" .env)"
printf '%s\n' "$env" > .env
