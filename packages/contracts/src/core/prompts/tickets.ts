import { z } from 'zod'
import type { CoreContext } from '#contracts/core/slots.ts'
import { definePrompt } from '#contracts/prompt/prompt.ts'

export const tickets = definePrompt(
  z.strictObject({}),
  (
    _params,
    { slots, paths }: CoreContext,
  ) => `Split the feature into tickets for the \`implement\` step, from the documents in its folder and from the feature input, when there is one. With neither, the step ends \`blocked\`: say in \`error\` that the feature has no document in its folder and no feature input.

${slots.tickets.documents}

${slots.ticket.sizing}

The request's \`graphs\` lists the ticket graphs: each one's name, description, steps in order with the paths each may write, and its ending (\`merge\`, \`ready-for-review\` or \`report\`). Route each ticket to the graph whose description fits it, and name it in \`graph\`; with one graph, omit \`graph\`. A ticket's scope stays within the paths the steps of its graph may write: a file no step of its graph may write makes the step return \`blocked\`, naming the file.

A ticket that renames, removes or changes what other files name lists in its scope every file \`git grep\` finds naming it: the README, the docs, the demo scripts and the demo app's overlay included.

Tickets that do not depend on each other run at the same time, each on a branch that lacks the others' code. A ticket depends on every ticket whose code its scope or its acceptance criteria need: the ticket of the docs and the demo depends on each ticket it documents or shows. Write them in the ticket, on a \`Depends on:\` line, and return the same ids in \`dependsOn\`. A ticket stacks on one ticket at most: of the tickets it depends on, one at most goes through a graph that ends on \`ready-for-review\`, and none when its own graph ends on \`merge\`.

When the plan names a ticket's tracker issue, such as \`EXP-2\`, return its key as \`trackerKey\`.

Write each to \`${paths.features}/<feature>/tickets/<NN>-<slug>.md\`, in delivery order: its goal, the tickets it depends on, scope, acceptance criteria each checkable by a test, one for each existing behaviour it must keep included, and what it leaves out. Commit them alone (\`docs(<feature>): split the feature into tickets\`) and push.`,
)
