import { definePrompt, z } from '@theodo/bernard/config'

export const plan = definePrompt(
  z.strictObject({}),
  (_params, { paths }) =>
    `Plan the feature with the developer, then write its plan to \`${paths.features}/<feature>/plan.md\`: its goal, the approach, the files and modules it changes, the decisions taken and why, and how each acceptance criterion is checked. Ask the developer what the codebase leaves open.`,
)
