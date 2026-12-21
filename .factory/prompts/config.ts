import { definePrompt, z } from '@theodo/bernard/config'

export const config = definePrompt(
  z.strictObject({}),
  () => `Make the tooling config change the ticket asks for, within the request's \`writeScope\`, until the checks are green. Do not commit.

When the request's \`failures\` sent the ticket back, give each finding of the \`handoff.json\` in its \`handoffDir\` a verdict, \`fixed\` or \`contested\` with a proof, and name that file in \`findingsFrom\`.`,
)
