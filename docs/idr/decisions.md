# An agent step's decisions

How an agent step logs the decisions it took, how a human confirms or changes them, and what the records keep of them.

- **A project configures it in**: [Operate a run](../recipes/operate.md#confirm-or-change-the-decisions-of-a-step).
- **Its words**: [the pipeline's glossary](../glossary/pipeline.md).

## What a step logs

- Every agent step's outcome holds `decisions`, an empty list when it took none. Each is `{ id, question, choice, why, options? }`, `choice` and `why` required (ADR-0081).
- A step that cannot choose returns `blocked`: a decision never goes without a choice (ADR-0081).
- The common instruction of every agent step asks for each decision the request and the documents did not settle, then gives the `decisionThreshold` slot's text, whatever the pipeline's policy (ADR-0081, ADR-0079).
- A `questioned` verdict of `implement` or `apply-review` names, in `decision`, the decision it logged to keep the code.

## The policy

- A pipeline's `decisions` is `block` or `decide-and-log`, `block` by default for every step, upstream, tickets and downstream (ADR-0081).
- The core's `optimise` and `maintenance` pipelines run under `decide-and-log` (ADR-0081).
- The scope check judges a step's outcome before its decisions.
- Under `block`, an outcome with a decision goes to `awaitingAnswers` before any other route, a `failed` or `blocked` result included (ADR-0081).
- Under `decide-and-log`, each decision is logged `taken-alone`, and the step routes on its result.

## Leaving `awaitingAnswers`

| Event | Condition | Where the step goes | Status of each decision |
|---|---|---|---|
| `decisions.confirmed` | none | `settling` | `confirmed` |
| `decisions.answered` | every answer equals its choice | `settling` | `confirmed` |
| `decisions.answered` | names every decision, one answer differs | `running`, the request holding `answers` | `changed` where it differs, else `confirmed` |

- `settling` runs no session: it routes the recorded outcome through the step's own routes, so a failed step takes its failure route and a blocked one lands on `blocked` (ADR-0081).
- The CLI refuses answers that name a decision the step did not take, or leave one unanswered, and records nothing.
- `bernard resume --keep` sends `decisions.confirmed`, `--answer <id>=<text>` sends `decisions.answered`; the viewer sends either.

## What the records keep

- Each agent decision is a `decision` line of kind `agent`, with its step, ticket, attempt, status and, when `changed`, the human's `answer` beside the `choice` (ADR-0081).
- A gate a policy approved alone is a `decision` line of kind `auto-approval`.
- A step's request holds, in `decisions`, every agent decision already taken for its feature and, for a ticket's step, for that ticket, each with its `answer`. The step's own decisions being answered come in `answers` instead (ADR-0081).
- A record or a trace of a past run is read loosely: an outcome's `openQuestions`, a `questions.answered` event, a decision of kind `open-questions` and a recorded policy named `openQuestions` stay readable. No write emits them, and a resume stays strict (ADR-0075, ADR-0081).

## The measure

- Per step, `count` is every agent decision, and `keptShare` is `confirmed` over `confirmed` and `changed`: a `taken-alone` decision counts in `count` only, and a step with no settled decision has no `keptShare` (ADR-0081).
- A past outcome with no `decisions` counts none.

## Where it lives

- `packages/contracts/src/handoffs/handoff.ts`: the decision of an outcome.
- `packages/contracts/src/step/answer.ts`, `packages/contracts/src/core/slots/delivery.ts`: the instruction and the `decisionThreshold` default.
- `packages/contracts/src/handoffs/implement.ts`, `packages/contracts/src/handoffs/apply-review.ts`: the `questioned` verdict.
- `packages/contracts/src/pipeline/pipeline.ts`, `packages/contracts/src/pipeline/core-pipelines.ts`: the policy and its defaults.
- `packages/contracts/src/record/record.ts`, `packages/contracts/src/record/trace.ts`: the `decision` line, the events and the loose reads.
- `packages/orchestrator/src/step/routes.ts`, `packages/orchestrator/src/step/node.ts`, `packages/orchestrator/src/step/guards.ts`: `awaitingAnswers` and `settling`.
- `packages/orchestrator/src/step/implementations.ts`: the statuses; `packages/orchestrator/src/step/request.ts`: the request's `decisions`.
- `packages/cli/src/answers/command-line-event.ts`, `packages/cli/src/answers/refusal.ts`: `--keep`, `--answer` and the refusals.
- `packages/telemetry/src/runs/step-baselines.ts`: the measure.

## Decisions

- [ADR-0081](../adr/0081-how-an-agents-decisions-are-recorded-and-confirmed.md): decisions with a required choice, blocking by default.
- [ADR-0079](../adr/0079-how-a-project-adapts-the-cores-prompts.md): a slot a project fills tunes every core prompt.
- [ADR-0075](../adr/0075-how-a-past-runs-data-is-read.md): a past run's data is read loosely, a resume is strict.
