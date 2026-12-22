import { defineSkills } from '@theodo/bernard/config'
import { codeReview, coreReviewers } from '@theodo/bernard/prompts'

export const skills = defineSkills({
  'code-review': {
    description:
      'Review the current change with three specialist reviewers (quality, security and bugs, tests) and merge their findings into one review handoff. Read-only.',
    prompt: codeReview(),
    subagents: coreReviewers,
    argumentHint: '[base-ref]',
    disableModelInvocation: true,
  },
})
