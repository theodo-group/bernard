import { agent, definePipelines, definePrompt, interactive, z } from '@theodo/bernard/config'
import { tickets } from '@theodo/bernard/prompts'

const plan = definePrompt(
  z.strictObject({}),
  (_params, { paths }) =>
    `Plan the feature with the developer, then write its plan to \`${paths.features}/<feature>/plan.md\`: its goal, the approach, the files and modules it changes, the decisions taken and why, and how each acceptance criterion is checked. Ask the developer what the codebase leaves open.`,
)

// The upstream skills are the project's to write: until it does, the feature starts from its plan.
export default definePipelines({
  pipelines: {
    default: {
      upstream: {
        start: 'plan',
        steps: {
          plan: interactive(plan(), {
            description: 'Plan a feature with the developer, in its `plan.md`.',
            onPass: 'tickets',
          }),
          tickets: agent(tickets(), { onPass: 'DELIVER' }),
        },
      },
    },
  },
})
