import { agent, definePipelines } from '@theodo/bernard/config'
import { tickets } from '@theodo/bernard/prompts'

// The upstream skills are the project's to write: until it does, the feature starts from its `plan.md`.
export default definePipelines({
  pipelines: {
    default: {
      upstream: {
        start: 'plan',
        steps: {
          plan: { interactive: true, onPass: 'tickets' },
          tickets: agent(tickets(), { onPass: 'DELIVER' }),
        },
      },
    },
  },
})
