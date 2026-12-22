# Core prompts log decisions, and the decision threshold slot

Graph: `ticket`
Depends on: 01-decisions-contract-and-kept-path

## Goal

Every core prompt that raises an open question logs a decision or returns `blocked`, and each team sets, through one slot, the threshold above which an agent logs a decision (ADR-0079, ADR-0080).

## Scope

- `packages/contracts/src/core/prompts/`: `implement.ts`, `apply-review.ts`, `prepare.ts`, `validate.ts`, `tickets.ts`, `ci-fix.ts`, `code-review.ts`, `report.ts`; `core/agents/review/quality.ts`, `security-bugs.ts`; `core/slots/maintenance.ts` where it names questions; their tests.
- `packages/contracts/src/core/slots/delivery.ts` and `descriptions.ts`: new slot `decisionThreshold` with the default text of the plan; `answer.ts` reads it in the common instruction so every agent step carries it.
- `.factory/prompts/plan.ts`, `proofread.ts`, `ui-review.ts`, `write.ts` and the rendered `.claude/skills/{code-review,proofread,ui-review,write}/SKILL.md` (re-rendered, not edited by hand).
- Every other file `git grep -i "open question"` finds in these folders.

## Acceptance criteria

1. No core prompt contains "open question" or tells the agent to return one; each says to log a decision or return `blocked` (`core-prompts` test over every prompt).
2. The `questioned` verdict of `implement` and `apply-review` and the arbitrations of `code-review` are answered with a logged decision, never a dropped finding (`core-handoffs.test.ts`).
3. The common instruction of every agent step contains the line "Log in `decisions` every decision you took that the request and the documents did not settle: the question, the choice you made and why." and the threshold text (`answer.test.ts`).
4. A project extending or replacing `decisionThreshold` in its slots changes the rendered prompt of every step; without it the default shows (slots test, ADR-0079 behaviour).
5. The slot has a description visible to projects on hover (`descriptions` test).
6. Existing behaviour kept: the other slots render unchanged, and the rendered `.claude/` folder of this repo equals a fresh render (the repo's render check).

## Leaves out

Docs of the slot (05), any contract field change (01).
