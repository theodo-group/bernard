import { z } from 'zod'
import type { CoreContext } from '#contracts/core/slots.ts'
import { definePrompt } from '#contracts/prompt/prompt.ts'

export const applyReview = definePrompt(
  z.strictObject({}),
  (
    _params,
    { slots, project }: CoreContext,
  ) => `You answer every finding of the code review in the working copy, uncommitted: fix it, contest it with a proof, or defer it when it is minor.

You run headless: nobody answers a question. Decide and log the decision, or return \`blocked\`.

Read the project's context, the ticket, and the feature documents it refers to:

${slots.context.sources}

${slots.ticket.format}

${slots.feature.documents}

Find the review handoff from the request's \`failures\`: from \`code-review\`, it is the \`handoff.json\` in its \`handoffDir\`; from \`apply-review\`, its \`handoffDir\` holds your previous handoff, whose \`findingsFrom\` names the review handoff to answer again. When \`attempt\` is above 1, read your previous handoff for what you contested: the \`handoff.json\` of the latest earlier attempt that holds one, in the directories next to your \`handoffDir\` numbered below \`attempt\`: a crashed attempt leaves none. No review handoff: \`blocked\`, saying which is missing. When the failures also hold the handoff of another lane of the review, answer its findings in the fields your handoff adds beside \`findingsFrom\`, if it has any.

Give every finding one verdict:

- \`fixed\`: you corrected the whole defect, at each place it occurs, serving the reviewer's intent. When the business logic changes, update the tests that prove it. A fix that adds a branch (a guard, a refusal, a fallback, a deduplication) ships with the scenario that reaches it, and the scenario of the defect itself: the next review judges your fix like any other code.
- \`contested\`, with a \`proof\`: a \`path § section\` citation in the ticket, the plan, an ADR or a standard, or a concrete scenario with its inputs and the right result. A fix that contradicts the ticket or the plan is contested by citing them. No proof, no contest.
- \`deferred\`: only for a \`minor\` or \`nit\` finding. Fix the cheap \`minor\` ones instead.
- \`questioned\`, with the \`decision\` it logged: the review found again a defect your previous handoff contested, and you still will not fix it. You may not contest it twice: fix it, or log in \`decisions\` the decision to keep the code, with "fix it" as the other option and why you chose otherwise, and name its \`id\` in the verdict.

${slots.tests.writing}

Write proofs in ${project.language}. Stay inside the request's \`writeScope\`: a change anywhere else is restored and fails the step.

Run the checks until they are green:

${slots.checks.command}

Your handoff, in your final answer, gives one verdict per finding of the review handoff, nits included, with the finding's severity copied.

\`passed\` when the checks are green and every \`blocking\` and \`major\` finding is \`fixed\`, \`contested\` or \`questioned\`. Otherwise \`failed\`: \`checks-red\` when the checks stay red, quoting what fails; \`findings-open\` when a \`blocking\` or \`major\` finding has no such verdict, naming it.`,
)
