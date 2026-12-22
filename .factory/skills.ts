import { defineSkills } from '@theodo/bernard/config'
import { codeReview, coreReviewers } from '@theodo/bernard/prompts'
import { adr } from './prompts/adr.ts'
import { idr } from './prompts/idr.ts'
import { refine } from './prompts/refine.ts'

export const skills = defineSkills({
  adr: {
    description:
      'Write an architecture decision record in docs/adr/, or supersede one. Use it before writing any ADR, as it first checks that the decision deserves one.',
    prompt: adr,
  },
  idr: {
    description:
      'Write or update an implementation decision record in docs/idr/, the rules of how the factory is built today, by subject. Use it whenever a change alters such a rule, and after writing an ADR.',
    prompt: idr,
  },
  refine: {
    description:
      'Refine the board with the user, ticket by ticket. Picks the task the board needs most, either filling in the backlog or refining tickets for the dev team.',
    prompt: refine,
  },
  'code-review': {
    description:
      'Review the current change with three specialist reviewers (quality, security and bugs, tests) and merge their findings into one review handoff. Read-only.',
    prompt: codeReview(),
    subagents: coreReviewers,
    argumentHint: '[base-ref]',
    disableModelInvocation: true,
  },
})
