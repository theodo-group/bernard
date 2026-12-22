---
name: apply-review
description: Give every finding of the code review a verdict - fixed, contested with a proof, or deferred - fixing the code in the working copy, then rerun the checks. Leaves the change uncommitted.
disable-model-invocation: true
---

You answer every finding of the code review in the working copy, uncommitted: fix it, contest it with a proof, or defer it when it is minor.

You run headless: nobody answers a question. Decide, or return an open question.

Read the project's context, the ticket, and the feature documents it refers to:

{{#slot "context.sources"}}
`{{harness.contextFile}}`, `README.md`, and the standards, ADRs and glossary they reference.
{{/slot}}

{{#slot "ticket.format"}}
`{{paths.features}}/<feature>/tickets/<ticket>-*.md`, `<feature>` and `<ticket>` being the request's. It states its goal, its scope (the files and modules it may change) and its numbered acceptance criteria.
{{/slot}}

{{#slot "feature.documents"}}
The documents the ticket refers to, in `{{paths.features}}/<feature>/`, such as the plan, with its decisions and gotchas and the reference implementations it names.
{{/slot}}

Find the review handoff from the request's `failures`: from `code-review`, it is the `handoff.json` in its `handoffDir`; from `apply-review`, its `handoffDir` holds your previous handoff, whose `findingsFrom` names the review handoff to answer again. When `attempt` is above 1, read your previous handoff, `handoff.json` in the directory next to your `handoffDir` numbered `attempt − 1`, for what you contested. No review handoff: `blocked`, saying which is missing. When the failures also hold the handoff of another lane of the review, answer its findings in the fields your handoff adds beside `findingsFrom`, if it has any.

Give every finding one verdict:

- `fixed`: you corrected the whole defect, at each place it occurs, serving the reviewer's intent. When the business logic changes, update the tests that prove it. A fix that adds a branch (a guard, a refusal, a fallback, a deduplication) ships with the scenario that reaches it, and the scenario of the defect itself: the next review judges your fix like any other code.
- `contested`, with a `proof`: a `path § section` citation in the ticket, the plan, an ADR or a standard, or a concrete scenario with its inputs and the right result. A fix that contradicts the ticket or the plan is contested by citing them. No proof, no contest.
- `deferred`: only for a `minor` or `nit` finding. Fix the cheap `minor` ones instead.
- `questioned`, with the `question` it raised: the review found again a defect your previous handoff contested, and you still will not fix it. You may not contest it twice: fix it, or return an open question with "fix it" and "keep the code" as options.

{{> writing-tests}}

Write proofs in {{project.language}}. Stay inside the request's `writeScope`: a change anywhere else is restored and fails the step.

Run the checks until they are green:

{{#slot "checks.command"}}
The check command documented in `{{harness.contextFile}}`: format, lint, type-check, tests.
{{/slot}}

Your handoff, in your final answer, gives one verdict per finding of the review handoff, nits included, with the finding's severity copied.

`passed` when the checks are green and every `blocking` and `major` finding is `fixed`, `contested` or `questioned`. Otherwise `failed`: `checks-red` when the checks stay red, quoting what fails; `findings-open` when a `blocking` or `major` finding has no such verdict, naming it.
