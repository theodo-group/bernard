import { definePrompt, z } from '@theodo/bernard/config'
import type { CoreContext } from '@theodo/bernard/prompts'

export const bugfixTickets = definePrompt(
  z.strictObject({ maxTickets: z.int().min(1).max(9) }),
  (
    { maxTickets },
    { slots, paths }: CoreContext,
  ) => `Split the bugfix's plan into tickets for the \`implement\` step. Read the code it cites.

${slots.tickets.documents}

A ticket fixes one work item of the plan's \`## Work items\`, and no more (a work item that names a bug fixes that bug, otherwise it is the defect to correct): each runs the whole delivery pipeline, and a bugfix goes into develop in small pull requests. A bugfix holds at most ${maxTickets} tickets: when its plan needs more, write none, and fail the step saying the bugfix is a feature.

Write each to \`${paths.features}/<feature>/tickets/<NN>-<slug>.md\`, in the plan's order: the defect, the scope of its fix, acceptance criteria each checkable by a test (the first reproduces the defect), the behaviour the fix must not change, and what it leaves out. Commit them alone (\`docs(<feature>): split the plan into tickets\`) and push.

A work item that asks a question to answer by measuring, and fixes nothing, goes through the \`spike\` graph, which ends on a report and lands no code. A work item whose fix adds no HTTP route goes through the \`storage\` graph, the others through \`api\`. A \`spike\` ticket depends on at most a \`storage\` ticket. A \`storage\` ticket ends on \`merge\`, so it lands in develop, and depends on no \`api\` ticket; an \`api\` ticket is merged by nobody, so its dependents stack on its branch. When the plan names a ticket's tracker issue, such as \`EXP-2\`, return its key.

Return in \`sharedRisk\` the one risk every ticket of the bugfix must keep in mind, such as a behaviour a fix could break elsewhere: each ticket's steps read it from the \`handoff.json\` in their request's \`ticketsHandoffDir\`.`,
)
