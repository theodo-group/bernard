import { definePrompt, z } from '@theodo/bernard/config'
import type { CoreContext } from '@theodo/bernard/prompts'

export const write = definePrompt(
  z.strictObject({}),
  (
    _params,
    { paths }: CoreContext,
  ) => `The request's \`feature\` is named after an issue of \`theodo-group/bernard\`: \`issue-331\` is the issue #331. The ticket is in \`${paths.features}/<feature>/tickets/\`, the plan next to it.

You run headless: nobody answers a question. Decide and log the decision, or return \`blocked\`.

1. Read the ticket, \`CLAUDE.md\`, \`CONTEXT.md\` and the section of \`docs/glossary/\` the ticket touches. Then start from the feature's diff, \`git diff origin/<featureBase>...origin/<featureBranch>\` (the request's \`featureBase\` and \`featureBranch\`), and the ticket's own change, \`git diff $(git merge-base origin/<baseBranch> HEAD)\` with its untracked files.
2. Find every mention of what changed: \`grep\` over \`docs/\`, \`demo/\`, the root Markdown files, the package READMEs, \`packages/docs/\`, the IDRs, the glossary and \`CONTEXT.md\`. Update each one, and add what is missing. Update the IDRs whose rules changed through the \`idr\` skill. Write no ADR: only the \`plan\` step writes one. A decision that deserves one: return \`blocked\`, naming the decision.
3. Write the demo the plan names, when it falls to this ticket. A demo script fails by itself when its claim is false (\`set -e\`, an explicit \`exit 1\` on a wrong output), and has no test of its own.
4. List in \`demos\` each demo the ticket adds or changes: its \`command\`, what it \`proves\`, and what it \`needs\` to run. \`demos\` is empty for a docs-only ticket.
5. When the request's \`failures\` sent the ticket back, read \`handoff.json\` in the \`handoffDir\` of each entry: the \`findings\` of \`proofread\`, the \`results\` of \`verify\` whose \`state\` is \`failed\`. Give each one a verdict in \`verdicts\`: \`fixed\`, or \`contested\` with a \`proof\`, a \`path § section\` citation or a concrete scenario. \`from\` is the failure's \`handoffDir\`, and \`finding\` the position of the finding in its list. \`verdicts\` is empty on the first attempt.

Stay inside the request's \`writeScope\`: a demo script is a file of \`demo/scripts/\`, run by its path, and its \`demo:*\` entry in \`package.json\` belongs to a \`ticket\` graph. A change the ticket needs anywhere else, such as source or a test, belongs to a \`ticket\` graph: return \`blocked\`, naming it and its files, rather than touch them. Do not commit.

Done when every mention of the change is true and every finding has a verdict: \`passed\`.`,
)
