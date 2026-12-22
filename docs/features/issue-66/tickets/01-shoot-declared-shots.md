# 1. `shoot.ts` takes declared shots

Graph: `ticket`. Depends on: none.

## Goal
`packages/viewer/screenshots/shoot.ts` can shoot a list of shots read from a JSON file, so the `ui-review` step can shoot the pages a ticket declares in its `shots` handoff (plan §2).

## Scope
- `packages/viewer/screenshots/**` (`shoot.ts`, a Zod schema of the declared shots, exported from that folder), `packages/viewer/test/shots.test.ts`, `packages/viewer/README.md` § Screenshots, and every file `git grep` finds naming `Shot.path` or the `path` field of the doc shots (`git grep -n "path:" packages/viewer/screenshots`), `.github/workflows/screenshots.yml` if it names it.
- Not `.factory/**`.

## Acceptance criteria
1. `Shot.path` is renamed `route`; the doc shots keep their `before` functions; `--dry-run` and `--out` behave as before and the dry-run check of CI still passes (test: dry run lists the same doc shots).
2. `--shots <file>` reads a JSON array `[{ name, route, ready, before? }]`; `before` is a list of `{ click: { role, name } } | { waitFor: { role, name } }`, mapped to `page.getByRole`; after them the shot waits for `document.getAnimations().length === 0` (test on the converter).
3. A route may hold `{run}` and `{feature}`, replaced by the ids of the fixture's run (test).
4. An invalid file, an unknown action or a `name` outside `[a-z0-9-]+` fails with a message and a non-zero exit (tests).
5. Without `--shots`, the doc shots run as today (test).
6. The schema is exported, and a sample shot parses with it (the sample is reused by ticket 4 against the handoff schema).
7. `packages/viewer/README.md` documents the flag and the JSON shape.

## Out of scope
The handoff schema in `pipelines.ts`, the `ui-review` skill, running Chromium in CI.
