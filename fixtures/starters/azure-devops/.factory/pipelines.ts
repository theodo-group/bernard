import { agent, definePipelines, interactive } from '@theodo/bernard/config'
import { tickets } from '@theodo/bernard/prompts'
import { plan } from './prompts/plan.ts'

// The upstream skills are the project's to write: until it does, the feature starts from its `plan.md`.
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
