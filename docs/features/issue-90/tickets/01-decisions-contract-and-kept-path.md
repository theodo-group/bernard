# Decisions replace open questions: contract, orchestrator, CLI

Graph: `ticket`
Depends on: none

## Goal

`outcome.decisions` (`{ id, question, choice, why, options? }`, `choice` and `why` required) replaces `outcome.openQuestions` for every agent step. The pipeline field `openQuestions` becomes `decisions` (`block` by default, `decide-and-log`). Under `block`, a waiting step can be left by keeping every choice, without running the step again, by the route its recorded outcome gives. Later steps' requests hold the decisions already taken. Past records stay readable (ADR-0075, ADR-0081).

## Scope

- `packages/contracts/src`: `handoff.ts`, `ids.ts` (`DecisionId`), `answer.ts` (the instruction and the line "Log in `decisions` every decision you took that the request and the documents did not settle: the question, the choice you made and why."; `stepInstructions` wording), `record.ts` (`decisions` written, `openQuestions` accepted on read; `decisions.answered`/`decisions.confirmed` events replace `questions.answered`; one decision record shape with status `taken-alone` | `confirmed` | `changed` and the gates' auto-approvals), `trace.ts`, `snapshot.ts` (waiting view and run view carry decisions), `pipeline-input.ts`, `pipeline.ts`, `core-pipelines.ts` (`optimise` and `maintenance` keep `decide-and-log`), `handoffs/implement.ts` and `handoffs/apply-review.ts` (the `questioned` verdict logs a decision or the step returns `blocked`), their tests.
- `packages/orchestrator/src` and `packages/orchestrator/test`: `step/guards.ts` (`blockedOnDecisions`, `answersEveryDecision`, `keepsAllDecisions`), `step/node.ts` (`awaitingAnswers` second exit and a `settling` state sharing the step's routes), `step/implementations.ts` (`logDecisions`, `recordAnswers` stamping `confirmed`/`changed`), `answer.ts`, `step/request.ts`, `step/step.ts`, `status.ts`, `describe.ts`, `command-step.ts`, `step/history.ts`, `lane-implementations.ts`, their tests.
- `packages/cli/src` and `packages/cli/test`: `command-line-event.ts`, `refusal.ts`, `waits.ts`, `commands/feature-picks.ts`, `commands/usage-options.ts`, `resume-command.ts` (`--answer <id>=<text>` stays; no `--answer` on a waiting step keeps every choice; `bernard resume` prints each decision with its choice), `progress.ts`, `pulse.ts`, `status.ts`, `digest.ts`, `records.ts`, `runners/tickets-handoff.ts` (loose read: `decisions`, or a past `openQuestions` as decisions with no choice), the inbox, their tests and helpers.
- `packages/testing/src` (doubles, past pipelines and traces keep `openQuestions`), `packages/harness-*` test doubles that name the field.
- `packages/viewer`: only the renames that keep it compiling and its tests green (`shared/actions.ts`, `shared/project.ts`, `src/interventions.ts`, `src/components/wait-dialogs.tsx`, `test/helpers.ts`, `screenshots/fixture-server.ts`); the visible work is ticket 03.
- Every file `git grep` finds naming `openQuestions`, `OpenQuestion`, `questions.answered`: `.factory/pipelines.ts`, `demo/app/.factory/pipelines.ts`, `demo/scripts/old-records.ts` (keeps writing `openQuestions` records), `fixtures/viewer-run/*` (kept as is), `packages/telemetry` fixtures and tests that name the field.
- `docs/adr/0025-...` is an accepted ADR and is not edited.

## Acceptance criteria

1. `OutcomeSchema` accepts `decisions` with `choice` and `why` required and `options` optional; an entry without `choice` is rejected (`handoff` test).
2. A new write of `openQuestions`, or a resume of a pipeline recorded with `openQuestions`, is refused; a read of a record, trace or pipeline holding `openQuestions` or `questions.answered` succeeds (`record.test.ts`, `trace.test.ts`, `past-pipelines` test).
3. Under `block`, a step returning one or more decisions enters `awaitingAnswers`; under `decide-and-log` it records them as `taken-alone` and goes on (`step/node.test.ts`).
4. Keeping every choice leaves `awaitingAnswers` without a second `runStep` and follows the route of the recorded outcome: `completed` goes on, `failed` takes the failure route, `blocked` lands on `blocked` (`step/node.test.ts`).
5. Answers naming every decision with at least one differing from the choice run the step again with `answers`; the records keep the human's answer beside the agent's choice, with status `confirmed` or `changed` (`step/node.test.ts`, `record.test.ts`).
6. A step's request holds the decisions already taken for its feature and, for a ticket step, for that ticket, with the human's answer when it differs, and not the step's own pending decisions (`step/request` unit test).
7. `bernard resume` with no `--answer` on a waiting step keeps every choice without running the step again; with `--answer` it changes the named decisions and runs the step again; the CLI refuses an answer to an unknown decision (`pnpm test:int packages/cli/test/resuming-a-run-of-skills.int.test.ts`).
8. `bernard status` and the digest list a run recorded with `openQuestions` as before (`pnpm test:int packages/cli/test/digest.int.test.ts`, `packages/cli/test/feature/status.int.test.ts`).
9. Existing behaviour kept: a step with no decision and no failure goes on exactly as before; `optimise` and `maintenance` still run under `decide-and-log`; a scope failure is judged before the decisions (`step/node.test.ts`).

## Leaves out

Prompt wording and the threshold slot (02), the viewer card and dialog (03), the measure (04), docs and demo (05).
