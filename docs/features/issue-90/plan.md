# Plan: log every decision an agent takes, and block on them under `block` (#90)

ADR: `docs/adr/0081-how-an-agents-decisions-are-recorded-and-confirmed.md` (`Proposed`, accepted at the `adr-review` gate). It holds the contract, the default policy (`block`, every step) and the required `choice`.

## Approach

`outcome.decisions` replaces `outcome.openQuestions` for every agent step. Each entry is `{ id, question, choice, why, options? }`. The pipeline field `openQuestions` becomes `decisions` (`'block' | 'decide-and-log'`, default `block`). The orchestrator state `awaitingAnswers` gains a second exit: confirming every choice. Reading past records is loose (ADR-0075): no migration, `openQuestions` stays readable.

Names: the glossary and `CONTEXT.md` keep the terms *step*, *gate*, *handoff*, *outcome*. This feature adds one term, **decision** (an agent's logged choice, with its status *taken alone*, *confirmed* or *changed*), and retires "open question" from the glossary's active vocabulary (listed under _Avoid_ with a pointer). The existing orchestrator `Decision` of ADR-0007 (kinds `open-questions`, `auto-approval`) is merged into the same record: see below.

## Files and modules

### 1. Contract: `packages/contracts/src`

- `handoff.ts`: `OpenQuestionSchema` becomes `DecisionSchema` `{ id, question, choice, why, options? }` (all strings `min(1)`, `choice` and `why` required, `options` the other choices considered), `OutcomeSchema.decisions` replaces `openQuestions`. The `.describe` text says to list only what the request and the documents did not settle.
- `ids.ts`: `OpenQuestionId` becomes `DecisionId`.
- `answer.ts`: the answer instruction replaces the `openQuestions` bullet with `decisions`; the prompt line becomes the ticket's wording: "Log in `decisions` every decision you took that the request and the documents did not settle: the question, the choice you made and why." plus the threshold slot (below). `stepInstructions` drops "or return an open question" for "decide, and log it in `decisions`".
- `record.ts`: `StepOutcomeSchema` accepts `decisions` and, for past lines, `openQuestions` (both optional on read; the writer emits `decisions`). `questions.answered` event is replaced by `decisions.answered`: `{ answers: { [decisionId]: string }, keptAll?: true }`, recorded with the human's answer beside the agent's choice. The orchestrator `DecisionSchema` (`kind: 'open-questions' | 'auto-approval'`) becomes a single record shape: `{ step, ticket?, attempt, kind: 'agent' | 'auto-approval', id?, question?, choice?, why?, answer?, status: 'taken-alone' | 'confirmed' | 'changed', detail }`; reads keep the past `open-questions` kind. 
- `trace.ts`: `STARTING_EVENTS` gets `decisions.answered`; the old `questions.answered` stays accepted by the loose readers.
- `snapshot.ts`: a waiting view `on: 'answers'` carries `decisions` (with their choices), not `questions`; the run view's `decisions` list holds every decision by ticket, step and attempt, with the gates' auto-approvals.
- `pipeline-input.ts`, `pipeline.ts`, `core-pipelines.ts`: `openQuestions` → `decisions`, default `block`; `optimise` and `maintenance` keep `decide-and-log`. JSDoc (it is project-facing) says what each policy does.
- Core handoffs `handoffs/implement.ts`, `handoffs/apply-review.ts`: the `questioned` verdict becomes a verdict that logs a decision (the finding is answered with the chosen resolution) or the step returns `blocked`. Same in the arbitrations of `code-review`.
- `core/prompts/*` (`implement`, `apply-review`, `prepare`, `validate`, `tickets`, `ci-fix`, `code-review`, `report`): every mention of "open question" becomes "log a decision, or return `blocked`".
- **The threshold slot** (macro-strategy 3): a new core slot `decisionThreshold` in `core/slots/delivery.ts`, described in `descriptions.ts`, with a default text: "Log only what the request and the documents left open and that a person other than you would have chosen differently or would want to know: a choice between two readings of the ticket, a trade-off, an assumption. Never log a choice the code style or a rule of the project settles, or a detail cheap to change." A project extends or replaces it in its config's slots (ADR-0079). Every core agent prompt, through `answer.ts`'s common instruction, reads it, so one slot serves all steps.

### 2. Orchestrator: `packages/orchestrator/src`

- `step/guards.ts`: `blockedOnQuestions` → `blockedOnDecisions` (`output.decisions.length > 0 && pipeline.decisions === 'block'`). `answersEveryQuestion` → `answersEveryDecision` against `last.decisions` ids. A new guard `keepsAllDecisions` for the event `keptAll`.
- `step/node.ts`, `awaitingAnswers`: two events.
  - `decisions.answered` with answers naming every decision and at least one differing from the agent's choice: `running`, action `recordAnswers` (as today, the step runs again with `answers`).
  - `decisions.confirmed` (all kept, or every answer equal to the choice): leaves by **the route the recorded outcome gives**, without running the step. Implemented as an `always`-style re-evaluation: a transient state `settling` with the same `routes` the `onDone` handler uses (`resultBlocked`, rerun class, `resultFailed`, completed), fed by the stored `last` outcome instead of an actor event. So a step that logged a decision and failed follows its failure route, never passes. `routes` guards take their input from `event.output`: they are rewritten to read `stepStateOf(context, step).last` so both the actor's `onDone` (after `recordOutcome`) and `settling` share them. This is the one structural change; `recordOutcome` is moved before the guards in `onDone` by making `routes` an `entry` action list.
  - A `scopePending` outcome is not an issue: scope checks run before `routes`.
- `step/implementations.ts`: `logOpenQuestions` → `logDecisions`, one record per decision (status `taken-alone`); `recordAnswers` stamps `confirmed` or `changed` on them, with the human's answer; `clearHumanInput` unchanged. Under `decide-and-log` the status stays `taken-alone`.
- `answer.ts`: the `HumanEvent` union, `answersCheck` (ids renamed), the `Decision` interface merged with the record above.
- `step/request.ts` and `step/step.ts`: `StepRequest.decisions` holds the decisions already taken for the feature and, when the step runs for a ticket, for that ticket, each with the human's answer when it differs. Not the step's own pending ones (they come in `answers` as today). 
- `status.ts`: the waiting view carries `decisions`; `describe.ts`: policy sentence reworded; `command-step.ts`, `step/history.ts`, `cli/src/pulse.ts`: `openQuestions: []` → `decisions: []`.
- A step with `result: 'blocked'` and decisions: `blocked` wins over `blockedOnDecisions`? Decision: the order stays as today (the decisions gate first), so a human sees the decisions and `settling` then lands on `blocked`.

### 3. CLI: `packages/cli/src`

- `command-line-event.ts`, `refusal.ts`, `waits.ts`, `feature-picks.ts`, `resume-command.ts`, `progress.ts`: `questions.answered` → `decisions.answered`. `bernard resume --answer <id>=<text>` stays; new `--keep` (or no `--answer` at all on a waiting step) confirms every choice, with the CLI refusing a mix it cannot read. `bernard resume` prints each decision with its choice. `progress.ts`: "N decision(s)".
- `status.ts`, `digest.ts`, `records.ts`, `runners/tickets-handoff.ts`: read the outcome loosely: `decisions` or, in a past record, `openQuestions` mapped to display-only decisions with no choice. `bernard status` and the digest list both.
- Inbox: `inbox.ts` accepts the new answer shape (a viewer answer lands in the inbox when a process drives the feature, ADR-0046).

### 4. Viewer: `packages/viewer/src`

- `features.$feature.index.tsx` `DecisionsCard`: lists every decision of the run grouped by ticket, step and attempt, with the gates' auto-approvals; each shows a badge *Taken alone*, *Confirmed* or *Changed* (with the human's answer beside the agent's choice). Title and empty text follow the card's French style; the title changes to "Décisions".
- `components/wait-dialogs.tsx`: the answers dialog lists decisions with the choice preselected, options as radio choices plus a free text; one button "Confirm all" sends `decisions.answered` with `keptAll`, changing one sends the answers. `interventions.ts`: new event label.
- A past run with `openQuestions` shows its questions with no choice, as "Taken alone"-less legacy entries (status *Asked*).
- Fixtures: `fixtures/viewer-run/*` keep their `openQuestions` (proof of loose reading) and one new fixture records decisions; screenshots refreshed by `pnpm demo` scripts, not by hand.

### 5. Past records (acceptance 5)

No migration. The schemas of records and traces accept `openQuestions` and `questions.answered` on read. A test over `fixtures/viewer-run` and `packages/testing/src/past-pipelines.ts` asserts the viewer, `bernard status` and the digest read a run written with `openQuestions`. A past pipeline with `openQuestions: 'block'` in its recorded pipeline is read; a resume stays strict (ADR-0075), so the engine refuses it.

### 6. This repo's overlay (`.factory/`)

`pipelines.ts`: `openQuestions` → `decisions`; this repo's prompts (`plan`, `write`, `proofread`, `ui-review`) change the wording. The repo keeps the default `block`, except the pipelines that set `decide-and-log` today, which keep it. The `plan` prompt line from the ticket is shared through the common instruction.

### 7. Docs, glossary, demo

- `CONTEXT.md` and `docs/glossary/pipeline.md`, `work-units.md`: term **decision** (and its three statuses), policy names, the `decisionThreshold` slot; "open question" goes under _Avoid_.
- `docs/pipeline.md`, `docs/observability.md`, `docs/overlay/pipeline.md`, README of the config: the policy `decisions`, the default `block`, and **how to set `decide-and-log`**, in the guide of the default ticket graph (no gate: every agent step can wait). `docs/observability.md`: the measure (decisions per step, how often the choice is kept).
- IDRs through the `idr` skill (`docs/idr/` subject of the pipeline's human steps), each rule citing ADR-0081.
- Demo: `demo/scripts/decisions.sh` plus a `demo/README.md` line under _What it shows_: runs a step on the fake harness that returns two decisions under `block`, waits, `bernard resume` keeps them all (the step is not run again), then a second step returns a decision, the demo changes it (`--answer`), and the step runs again with `answers`. `demo/scripts/old-records.ts` keeps writing `openQuestions` records and shows them readable. Wired into `pnpm demo:replay` if the other scripts are.

### 8. Measure (acceptance 4)

The record keeps `answer` and `status` beside `choice`. `packages/telemetry/src/runs`: a `decisions` aggregate per step (count, kept share: `confirmed` / all with a human outcome), exposed by `optimise` and the digest. Records with `openQuestions` count as zero decisions.

## Decisions taken

1. **One record shape for the orchestrator's auto-decisions and the agent's**, so the viewer has one list: the card lists both, the kind tells them apart.
2. **`decisions.confirmed` is a new event rather than an answers payload with every choice**, so "keep all" never depends on the human re-typing choices, and `bernard resume` with no `--answer` confirms. Changing any decision uses `decisions.answered` and runs the step again, as the ticket says.
3. **The kept path re-evaluates the recorded outcome through the step's own routes**, rather than assuming `completed`, so failure routes hold (ticket's "Watch out for").
4. **The threshold is a slot with a default**, in the core, per ADR-0079: no new config field.
5. **`blocked` outcome with decisions**: the decisions gate first (a human sees what the agent decided), then confirming lands on `blocked`.
6. **No rename shim**: `openQuestions` is not accepted by a new write or a resume, only by reads.
7. **One ticket**: the run splits it. Suggested slicing for the `tickets` step: (a) contract + orchestrator + CLI rename with the kept path and request fields; (b) core prompts, threshold slot, overlay; (c) viewer, status and digest legacy reads; (d) measure, docs, glossary, IDRs, demo.

## Acceptance criteria and checks

1. *Every agent step logs decisions; the viewer lists them, marked taken alone, confirmed or changed*: contract tests (`handoff`, `answer`, `core-handoffs`), a viewer test on the card with the three statuses, fixture run.
2. *Under `block`, keeping every choice goes on without running the step again; changing one runs it again with the answers; viewer and `bernard resume` both*: `step/node.test.ts` (kept → no second `runStep`; failed + decisions + kept → `failed` route; changed → `running` with `answers`), a `bernard resume` integration test (`pnpm test:int packages/cli/test/…`), a viewer dialog test.
3. *A later step's request holds the decisions already taken for its feature and ticket*: `step/request` unit test, including the human's differing answer.
4. *The records keep the human's answer beside the choice*: `record.test.ts`, `records.test.ts`, telemetry test of the kept share.
5. *A run recorded with `openQuestions` stays readable in the viewer, `bernard status` and the digest*: `past-pipelines` and `fixtures/viewer-run` tests, `old-records` demo check, `digest.int.test.ts`.
6. *A demo shows a step that waits, confirmed once and changed once*: `demo/scripts/decisions.sh`, listed in `demo/README.md`; a demo check test like `packages/cli/test/demo/checks/*`.
