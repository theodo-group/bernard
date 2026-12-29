# Demo of the review bundle with unusual names

Graph: ticket
Depends on: 01-review-bundle-odd-names

## Goal

A standalone demo check, needing no Coder and no token, shows that the bundle carries every file of the ticket's reproduction.

## Scope

- `demo/scripts/maintain/review-bundle-names.sh`
- `package.json`: the `demo:review-bundle-names` alias
- `demo/README.md`: listed under _What it shows_

The `ticket` graph is used because `package.json` is outside the `docs-demo` graph's scope.

## Acceptance criteria

1. `pnpm demo:review-bundle-names` builds a temp repo with the ticket's seven files, runs `bernard review-bundle`, and exits 0.
2. The script exits non-zero unless 7 of 7 files are reviewable and `src/[a].ts` shows one changed line.
3. It removes its temp repo on exit.
4. Kept: the other `demo:*` aliases and the other maintain scripts are unchanged.
5. The `CONTRIBUTING.md` checks pass.

## Leaves out

Any change to `core/scripts/build-bundle.mjs` or the tests.
