# `bernard status` shows unambiguous dates

Graph: ticket
Depends on: none

## Goal

Replace the `fr-FR` dates of the CLI with `YYYY-MM-DD HH:mm`, the same on every machine (plan.md §6).

## Scope

- `packages/cli/src/status.ts` (line ~256) and `packages/cli/src/session/session.ts` (line ~97): one helper `formatMinute(date)`, local zone; the session log line keeps seconds
- Their unit and integration tests, with `TZ` set
- Any doc or demo script that quotes the old format: `git grep` for `fr-FR` and for a date shown by `bernard status` in `docs/`, `demo/`, `README.md`, `packages/docs/`

## Acceptance criteria

1. `formatMinute(new Date(...))` gives `2026-12-23 14:05` under two different `TZ` values, each the local time (unit test).
2. `bernard status` prints its dates in that format whatever `LANG` is (integration test).
3. The session log line is `YYYY-MM-DD HH:mm:ss`.
4. `grep -r "fr-FR" packages/cli/src` is empty.
5. Kept: the rest of `bernard status` output (columns, sentences, ordering) is unchanged.
6. `pnpm check` passes.

## Leaves out

The viewer's `fr-FR` (ticket 01), the CLI's messages, which stay in English.
