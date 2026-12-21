import { definePipelines } from '@theodo/bernard/config'

// The upstream skills are the project's to write: until it does, the feature starts from its `plan.md`.
export default definePipelines({
  pipelines: {
    default: {
      upstream: {
        start: 'plan',
        steps: {
          plan: { interactive: true, onPass: 'tickets' },
          tickets: { onPass: 'DELIVER' },
        },
      },
    },
  },
})
