import { definePrompt, z } from '@theodo/bernard/config'
import type { CoreContext } from '@theodo/bernard/prompts'

export const plan = definePrompt(
  z.strictObject({}),
  (
    _params,
    { paths }: CoreContext,
  ) => `The request's \`feature\` is named after the feature ticket, an issue of \`theodo-group/bernard\`: \`issue-331\` is the issue #331.

You run headless: nobody answers a question. Decide and log the decision, or return \`blocked\`.

1. Read the ticket with \`gh issue view <number> --comments\`, then \`CLAUDE.md\`, \`CONTEXT.md\` then the section of \`docs/glossary/\` the ticket touches, and the IDRs, ADRs and code the ticket touches.
2. Write \`${paths.features}/<feature>/plan.md\`: the approach, the files and modules it changes, the decisions you took and why, and how each acceptance criterion is checked. Use the terms of \`CONTEXT.md\` and its sections in \`docs/glossary/\`.
3. A question the ticket and the codebase leave open: decide, and log the decision in the plan.
4. Every feature added to the factory ships with a way to show it in the demo app (\`demo/\`): name it in the plan, a demo script or a part of \`pnpm demo:replay\`, listed under _What it shows_ in \`demo/README.md\`.
5. A decision that deserves an ADR: write it with the \`adr\` skill in this run, so it is \`Proposed\`, and cite it in the plan. Only this step writes an ADR. A human accepts it at the \`adr--review\` gate before the tickets are split.
6. The request's \`feedback\`, when present, is what the reviewer of the \`adr--review\` gate asked to change: apply it to the plan and the ADR. When it says the decision deserves no ADR, delete the ADR file and its mentions in the plan, and say so in the plan.

Done when the plan covers every acceptance criterion: \`passed\`, with \`slug\`: two to four lowercase words joined by hyphens that name the feature, such as \`fold-fix-ci-into-pr\`. It names the feature's branch. A feature too vague to plan: \`blocked\`, naming what is missing.`,
)
