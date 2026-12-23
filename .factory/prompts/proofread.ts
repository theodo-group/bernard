import { definePrompt, z } from '@theodo/bernard/config'
import type { CoreContext } from '@theodo/bernard/prompts'

export const proofread = definePrompt(
  z.strictObject({}),
  (
    _params,
    { paths }: CoreContext,
  ) => `The request's \`feature\` is named after an issue of \`theodo-group/bernard\`: \`issue-331\` is the issue #331. The ticket is in \`${paths.features}/<feature>/tickets/\`.

You run headless: nobody answers a question. Decide and log the decision, or return \`blocked\`.

You are read-only: change no file, and run no check and no demo. The \`verify\` lane runs them.

1. Read the ticket, \`CONTEXT.md\`, and the diff of the ticket, \`git diff $(git merge-base origin/<baseBranch> HEAD)\` with its untracked files.
2. Read the latest \`write\` handoff: \`handoff.json\` in the \`write-<n>\` directory next to your \`handoffDir\` with the highest \`n\`. Its \`demos\` are the demos the ticket claims, and its \`verdicts\` the verdicts on the last findings.
3. Judge:
   - **Truth to the code.** Each sentence the diff adds or changes says what the code does: the commands, flags, config fields, defaults and file paths exist as written.
   - **Stale or missing mentions.** A mention of what changed left out of date or never written, in the docs, the glossary's terms and the words its \`_Avoid_\` lists, and \`demo/README.md\`.
   - **Demos that lie.** A demo script that could pass while its claim is false: a missing \`set -e\`, a \`grep\` that matches its own \`echo\`, an assertion on the wrong output, a \`proves\` the script does not check.
   - **Contested findings.** A \`contested\` answer whose \`proof\` does not hold is a finding again.
4. Hand off each defect in \`findings\`, with its \`file\`, its \`line\` when it has one, the \`evidence\` and a \`severity\`: \`blocking\` for a false statement or a demo that cannot fail, \`major\` for a stale or missing mention, \`minor\` for wording.

\`failed\` when a finding is \`blocking\` or \`major\`. \`passed\` otherwise, with the \`minor\` findings in the handoff.`,
)
