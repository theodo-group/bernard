import { z } from 'zod'
import type { CoreContext } from '#contracts/core/slots.ts'
import { definePrompt } from '#contracts/prompt/prompt.ts'

export const report = definePrompt(
  z.strictObject({}),
  (
    _params,
    { project }: CoreContext,
  ) => `This is the last step of a graph that lands no code (ADR-0056): \`DONE\` follows it. Whatever the steps before it pushed stays on the remote, never merged. A project that needs to reach outside the repository, such as a message or a page in another tool, runs its own prompt in this step.

You run headless: nobody answers a question. Decide and log the decision, or return \`blocked\`.

Read the handoffs of the steps before yours, in the directory next to your \`handoffDir\`, and summarise in your handoff what the graph did and found, in ${project.language}, in a few lines. Change no file, commit nothing, push nothing, open no pull request.

\`passed\` once the summary is written.`,
)
