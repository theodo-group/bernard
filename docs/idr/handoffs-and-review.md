# Handoffs and review

What a step's session ends with, how its handoff is declared, written and read, how code review runs, and how a finding is answered.

- **A project configures it in**: [Handoffs](../overlay/steps.md#handoffs), which holds how to declare one and what the config load refuses, and [Subagents](../overlay/prompts.md#subagents).
- **The review's criteria are**: [slots](../overlay/prompts.md#slots).
- **Its words**: _Handoff_, _Outcome_, _Finding_, _Verdict_ and _Contest_ in the [glossary](../glossary/pipeline.md).

## The answer

- An agent step's session ends with one answer of two keys: `outcome`, which the orchestrator branches on, and `handoff`, which the next steps and commands read (ADR-0025).
- One schema, built from the step's handoff, covers both keys and refuses any other. It is exported as draft-7 JSON Schema (ADR-0006).
- An answer that does not match it is a [crash](failures-and-human-events.md#what-a-step-ends-on), not a result.

| Harness | How the schema reaches the session |
| --- | --- |
| Claude Code | As the schema of the session's structured output, which the driver checks again with Zod |
| GitHub Copilot | Written in the prompt: the last `json` block of the session's last message is checked with Zod |
| Pi | It has no driver: `bernard run` refuses it |

- A rule that JSON Schema does not carry, such as each reviewer listed once, is checked by Zod only, on the finished answer.
- A schema proves what one answer can: a `contested` verdict has its proof, a `questioned` one names a decision the same outcome logs.
- A rule that spans handoffs is in the prompts, and no code checks it.

## Named handoffs

- A handoff is a named schema, tied to no prompt. A step answers with the one its `handoff` names, else the one of its name (ADR-0025).
- A segment call's copy of a step keeps the name it has in the segment.
- With neither, the handoff is `{ summary }`, and `bernard sync` warns about it in every graph, bar the `tickets` step and an interactive step.
- The core's are in `CORE_HANDOFFS`. A project's entry of the same name adds its fields to the core's, and any other entry holds its own fields only.
- A project builds its schemas with the `z` of `@theodo/bernard/config`, the core's own Zod, so the two compose (ADR-0011).
- What a field means is said in its `.describe()`, which the session reads in the schema. The core's prompts carry no JSON example of a handoff.
- A command step names none: it hands off the `handoff` object of its `result.json`, or `{}`, against no named schema.
- The runner parses only the `tickets` of a feature's `tickets` step. A command that reads an earlier command's handoff parses it itself, as `bernard maintenance scope` does with its last scan's.
- A gate, a parallel step and an interactive step hand off nothing.

## Writing and reading

- The runner writes `handoff.json` in the attempt's folder of the [record](records-and-resume.md), `<step>-<n>/`, redacted. A session is told never to write it (ADR-0025).
- A `failed` or `blocked` answer is written too. A crash has no handoff. A handoff that cannot be written is a crash.
- A step finds the failed attempt's in its `failures[].handoffDir`, and other earlier ones by the folders next to its own `handoffDir`.
- A ticket's steps read a copy of the `tickets` handoff, in `ticketsHandoffDir`. A step whose copy the records lack is `blocked`.
- The `describe` step of a feature reads a copy of the handoffs of the feature's tickets, each since the ticket last started afresh, at the paths `ticketStepHandoffs` lists: they ran in other working copies. The description takes the tickets' screenshots and unfixed and contested findings from them. They are listed in the order they ran, one the records lack included. An attempt that crashed has none.
- A gate reads no document and changes no handoff. Changes requested rerun a step with the [feedback](pipeline-graph.md#gates).
- `bernard ready-for-review` writes the pull request from the latest `describe` handoff of its segment call.

## Subagents

- A fan-out that belongs to one step runs inside its session. The orchestrator runs steps, the lanes of a [parallel step](steps-and-endings.md) included (ADR-0008).
- On Claude Code, the driver passes the step's subagents to the session and turns background tasks off, so that it answers once they are done.
- On GitHub Copilot, the prompt holds them, and asks for each call in sync mode.
- On Pi, `bernard sync` renders them and pins the `pi-subagents` package that runs them.

## Code review

These are what the `codeReview` prompt asks of its session. Of them, the schema enforces only that the reviewers are all listed once, or none is.

- The checks run first. Red ones fail the step with `checks-red`, and no reviewer is launched.
- A review that stops before its reviewers hands off no reviewer and no finding, and `bundle` only when it built one.
- `bernard review-bundle` writes the change in one file, which the three reviewers read.
- `review-quality`, `review-security-bugs` and `review-tests` are launched once each, in one message. None is relaunched (ADR-0034).
- Each writes a report. The session reads it: no code checks a report against a schema.
- A reviewer with no valid report is lost: it is handed off with `0` files reviewed.
- The session reads no code. It drops a finding whose citation resolves to nothing, merges duplicates, and adds or regrades none.
- The step is `failed` when a `blocking` or `major` finding is kept, else `passed`, a lost or partial reviewer included. Only a full review is called clean.
- Run by hand, it prints its handoff, which no runner writes.
- The handoff of a full review lists every kept finding, nits included, and each of the three reviewers once with what it covered.

## Answering findings

`implement` answers the findings of `validate`, and `apply-review` those of `code-review`. The loop is the graph's: the failing step routes to the fixing one.

| Verdict | It says | Carries |
| --- | --- | --- |
| `fixed` | The defect is corrected | |
| `contested` | The code is right | A proof: a `path § section` citation or a concrete scenario |
| `deferred` | Left as it is, `apply-review` only, for a `minor` or `nit` finding | |
| `questioned` | A contested defect found again is kept | The `id` of the [decision](decisions.md) the step logged |

- A verdict cites its finding by position in the handoff that `findingsFrom` names. In `apply-review`, it copies the severity (ADR-0019).
- The prompts ask for one verdict per finding. Nothing checks the path, the positions, the count or the copied severity.
- `implement` passes when every finding has a verdict, every acceptance criterion a test, and the checks are green.
- `apply-review` passes when the checks are green and each `blocking` and `major` finding is `fixed`, `contested` or `questioned`.
- `validate` is told never to read an earlier handoff of the record. The `code-review` prompt names none (ADR-0019).
- The fixing step reads its own previous handoff: the latest earlier attempt's that holds one, as a crash leaves none. A contested defect that is found again is fixed or `questioned`, never contested twice.
- Whether two findings are the same defect is the step's judgment.
- A contest nobody finds again stands.
- The template of a pull request's description has a paragraph for the findings the review left unfixed.
- After an exhausted code review, `describe` leaves its findings as they are and lists them there.

## Where it lives

- `packages/contracts/src/handoffs/`: the outcome and the core's handoffs, `CORE_HANDOFFS` in `index.ts`, the findings and the verdicts.
- `packages/contracts/src/step/answer.ts`: the schema of an answer, its check, and what a session is told.
- `packages/contracts/src/config/config-checks.ts`: the handoffs the config load refuses.
- `packages/cli/src/overlay/rendered-output.ts`: the warning on a step with no handoff.
- `packages/harness-claude-code/src/driver.ts`, `packages/harness-copilot/src/driver.ts`, `packages/harness-pi/src/pi.ts`: each harness.
- `packages/cli/src/runners/attempt.ts`, `runner.ts` and `handoffs/`: the writing, the folders and the copies.
- `packages/cli/src/delivery/delivery.ts`: the reading of the `describe` handoff.
- `packages/contracts/src/core/prompts/`: `code-review.ts`, `apply-review.ts`, `implement.ts`, `validate.ts` and `prepare.ts`.
- `packages/contracts/src/core/agents/review/` and `packages/contracts/src/core/slots/review.ts`: the reviewers and their report.
