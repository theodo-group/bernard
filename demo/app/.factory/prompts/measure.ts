import { definePrompt, z } from '@theodo/bernard/config'

export const measure = definePrompt(
  z.strictObject({}),
  () => `The ticket is a question, not a change: read it, then answer it with a measure, such as the time a query takes on a large table, run in the working copy against its database. Put what you write for the measure in \`tmp/\`, which the write scope allows, and commit nothing: this ticket lands no code (ADR-0056), and the \`report\` step after you says what you found.

Put the question, the figures you measured and your answer in the summary of your handoff, in a few lines.

\`passed\` once the question is answered.`,
)
