# Plan: one `Owner` class names a feature or one of its tickets (#107)

No ADR: the ticket says this is an implementation detail, and no decision here has a reason worth a dated log. If a rule is worth stating it goes in the IDR of its subject (records layout / traces), updated in the last ticket.

## Approach

Add `Owner` to `packages/contracts/src/owner.ts` (beside `ids.ts`; `contracts` is already imported by the orchestrator, CLI, telemetry and the viewer, whose pages import `@bernard/contracts/ids` today, so no new dependency edge). It is a plain class built from the pair, `new Owner(feature, ticket?)` / `Owner.of({ feature, ticket })`; requests, records, traces and snapshots keep holding the plain `feature` and `ticket`. `RecordOwner` (`orchestrator/record/layout.ts`) stays the plain-pair type (or is replaced by a contracts `OwnerPair` type it re-uses); `Owner` structurally satisfies it, so ports and adapters keep their signatures.

Members, each the single place its name is written:

| Member | Today | Value (unchanged) |
| --- | --- | --- |
| `name` | `ticket ?? 'feature'` (`layout.ts`, `remote-records.ts`, `tracked.ts`, `replay.ts nameOf`, `testing/doubles.ts`) | ticket id, or `feature` |
| `label` | `the feature` / `ticket <id>` (`block.ts`, `inbox.ts`, `progress.ts`, `pulse.ts`, `session.ts`, `missing-supervisor.ts`) | the exact strings each message prints today (`feature` vs `the feature` differs per message: `label` is `the feature` / `ticket <id>`; a caller that prints bare `feature` keeps its message by adopting the `label` wording only if its tests and docs say so, otherwise it is listed under Decisions) |
| `actorId` | `feature` / `ticket-<id>` (`orchestrator/feature.ts`, `status.ts`, `replayed-events.ts`, `telemetry/span-attributes.ts`, `runs/actors.ts`, `runs/features.ts`, viewer `derive.ts` etc.) | `feature`, `ticket-<id>` |
| `Owner.ofActor(actorId, feature)` | `ticketOfActor`, `startsWith('ticket-')` parses | reads it back; returns the ticket or `undefined` |
| `workingCopyKey` | `live-sessions.ts`, `live-attempts.ts` (`${feature}/${ticket ?? ''}`) | keeps today's string |
| `attemptKey(step, attempt)` | `step/implementations.ts`, `record/replay.ts`, `run/trace.ts`, `runs/actors.ts`, `runs/step-baselines.ts` | see decision 3 |

`FEATURE_ACTOR_ID`, `TICKET_ACTOR_PREFIX`, `ticketActorId` and `FEATURE` become private to `Owner` (or are deleted) once their callers moved.

## Decisions

1. **Lives in `packages/contracts`**, as the ticket proposes: all four consumers already import from it, including the viewer page.
2. **A class, with no zod schema.** Nothing parses an `Owner` from the wire: the stored shape stays `feature` + `ticket`. Telemetry/viewer parse an actor id through `Owner.ofActor`.
3. **Attempt keys.** The five sites do not all write the same string (`<name> <step> #<n>` in replay, `<ticket>/<step>/<n>` in the CLI trace). Stored or shown output must not change, so `Owner` offers one method per distinct format only where the strings differ and are persisted; the implementer lists each site's format first, and where two are only in-memory keys they take the replay format. Each format is written once, in `Owner`.
4. **Past records and traces stay readable (ADR-0075).** No rename of any stored name; `Owner.ofActor` accepts every actor id past traces contain (`feature`, `ticket-<id>`). Past-trace fixtures in `packages/testing/src/past-traces.ts` are not edited and must keep passing.
5. **No comments added** beyond a JSDoc on the class, per CLAUDE.md warnings-only rule. Vocabulary: `Owner` is not yet in `CONTEXT.md`; add a one-line entry (glossary `work-units.md` section) stating it names a feature or one of its tickets, in the same step that introduces the class.
6. **Demo:** this is an internal refactor with no new feature behaviour; `pnpm demo:replay` already exercises records, traces and messages, so it is the check that nothing shown changed. No new demo script.

## Files by ticket (one package at a time; the tickets stack)

1. **contracts: `Owner` and its tests.** `packages/contracts/src/owner.ts`, `owner.test.ts`: each member, feature and ticket cases, and a round trip `Owner.ofActor(owner.actorId, feature)` equals the owner (reads back the actor's id it builds), plus past ids (`feature`, `ticket-01`) and ids that are no actor of a ticket. `CONTEXT.md` entry.
2. **orchestrator:** `record/layout.ts`, `record/replay.ts`, `record/record.ts`, `feature.ts`, `status.ts`, `replayed-events.ts`, `live-sessions.ts`, `step/implementations.ts`, `feature-command.ts`; `testing/doubles.ts` follows.
3. **CLI:** `remote-records.ts`, `runners/tracked.ts`, `runners/live-attempts.ts`, `runners/missing-supervisor.ts`, `block.ts`, `inbox.ts`, `progress.ts`, `pulse.ts`, `session.ts`, `run/trace.ts`, MongoDB adapters' `ticket ?? null` stay (the stored column is the plain ticket).
4. **telemetry and viewer:** `span-attributes.ts`, `runs/actors.ts`, `runs/features.ts`, `runs/step-baselines.ts`, `spans/spans.ts`; viewer `run/derive.ts`, `routes/features.$feature.*`, `components/*` that build or parse `ticket-<id>` or print `ticket ?? 'feature'`. Update the IDR of records/traces if it states the actor id rule, pointing at `Owner`.

Each ticket ends with `grep` showing no remaining hand-written `ticket-${`, `'ticket-'`, `ticket ?? 'feature'`, `` `ticket ${ `` in its package.

## Acceptance criteria

- *Each name is written once, in `Owner`, and the files above use it*: the greps above return nothing outside `owner.ts` (and tests of past formats); reviewed per ticket.
- *Names stored or shown do not change*: existing record-layout, trace, message and replay tests pass unmodified (`pnpm test`, plus `pnpm demo:replay`); past-trace fixtures stay readable (ADR-0075).
- *Unit tests of `Owner`, one reading back the actor's id it builds*: `owner.test.ts` (ticket 1).
- Checks per ticket: typecheck, lint, unit and integration tests of the touched package.
