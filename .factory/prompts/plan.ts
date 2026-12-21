import { definePrompt, z } from '@theodo/bernard/config'
import type { CoreContext } from '@theodo/bernard/prompts'

export const plan = definePrompt(
  z.strictObject({}),
  (
    _params,
    { paths }: CoreContext,
  ) => `The request's \`feature\` is named after the feature ticket, an issue of \`theodo-group/bernard\`: \`issue-331\` is the issue #331.

You run headless: nobody answers a question. Decide, or return an open question.

1. Read the ticket with \`gh issue view <number> --comments\`, then \`CLAUDE.md\`, \`CONTEXT.md\` then the section of \`docs/glossary/\` the ticket touches, and the IDRs, ADRs and code the ticket touches.
2. Write \`${paths.features}/<feature>/plan.md\`: the approach, the files and modules it changes, the decisions you took and why, and how each acceptance criterion is checked. Use the terms of \`CONTEXT.md\` and its sections in \`docs/glossary/\`.
3. A question the ticket and the codebase leave open: decide, and log the decision in the plan.

Done when the plan covers every acceptance criterion: \`passed\`, with \`slug\`: two to four lowercase words joined by hyphens that name the feature, such as \`fold-fix-ci-into-pr\`. It names the feature's branch. A feature too vague to plan: \`blocked\`, naming what is missing.`,
)
