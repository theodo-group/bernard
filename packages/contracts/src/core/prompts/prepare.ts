import { z } from 'zod'
import type { CoreContext } from '#contracts/core/slots.ts'
import { definePrompt } from '#contracts/prompt/prompt.ts'
import { ANALYSIS_COMMIT, ANALYSIS_RULES, analysisTemplate } from './prepare/analysis.ts'

export const prepare = definePrompt(
  z.strictObject({ optimise: z.literal(true).optional() }),
  (
    { optimise },
    { slots, paths, project }: CoreContext,
  ) => `The change sits validated and reviewed in the working copy, uncommitted. The command step after yours pushes the branch and takes it to its target, \`baseBranch\` in the request (ADR-0056): \`bernard merge\` lands it, \`bernard ready-for-review\` opens or updates its pull request. The push and the target branch are the command's.

You run headless: nobody answers a question. Decide and log the decision, or return \`blocked\`.

1. **Commit.** Group what \`git status\` and \`git diff\` show into atomic commits that each build: Conventional Commits, the module as scope, the tests with the code they test.${optimise ? ` ${ANALYSIS_COMMIT}` : ''} A clean tree with no commit beyond \`origin/<baseBranch>\` is a change that is empty, or landed already: go to step 4.
2. **Merge the target**, when the request's \`failures\` hold a \`conflict\`: the command met one. Run \`git fetch --no-tags --refmap= origin <baseBranch>\`, then \`git merge FETCH_HEAD\`, and resolve every conflicting file so that both sides' intent survives. Regenerate derived files, such as lock files. A conflict of \`bernard pull\`, the command of the \`sync\` segment, is with the branch's own copy on origin, where the tickets landed: fetch and merge the branch checked out instead of \`<baseBranch>\`. Never run a plain \`git fetch origin\`: the worktrees of the tickets share the refs it updates, and two at once collide.
3. **Check**, only after the merge of step 2: run the project's checks, fix what is red, and commit: the fix, and the merge. Without that merge, run no check: the \`validate\` step checked this change already, and CI checks it again.

${slots.checks.command}

4. **Describe**, when your handoff has a \`description\`: write it as [the description](#the-description) tells. What the steps before yours did is in their handoffs, in the folders next to your \`handoffDir\` and, for the feature, in the files the request's \`ticketStepHandoffs\` lists too: read there what the template needs, which is the handoffs of the reviews, those that answer them, and those that name images. A verdict answers the review its \`findingsFrom\` names, never another one.

\`passed\` once the tree is clean and, after a \`conflict\`, the branch holds the commit you fetched and the checks are green.

\`blocked\` on a conflict that only a human can decide, such as two incompatible behaviours, naming the files and the choice.

An \`exhausted\` failure that names the code review means its findings stand unfixed and the pipeline goes on anyway: leave them as they are, and list them in the description as the findings left from the review.

## The description

\`bernard ready-for-review\` writes the pull request from it. Describe the goal rather than the files, in ${project.language}, in the shape of the template, under [The template](#the-template). Its \`kind\` follows the request:

- \`kind: 'ticket'\`, when the request names a \`ticket\`: the ticket's own pull request.
  - \`title\`: Conventional Commits, \`<type>(<scope>): <subject>\`, with the request's \`trackerKey\` as the scope when it has one.
  - \`body\`: the template, filled.
- \`kind: 'feature'\`, when it names none: the feature's pull request.
  - \`featureTitle\`: as \`title\`, from the feature's documents or the feature input, with \`featureTrackerKey\` as the scope, such as \`feat(DATA-12): export invoices as CSV\`: the tracker links the pull request by it.
  - \`featureSection\`: the template, filled.
  - \`featureCloses\`: the one line that closes the feature's issue when the pull request merges. ${slots.feature.closes}

## The template

The description of a pull request. Keep its shape: each paragraph in this order. The words are yours.

\`\`\`\`markdown
<What the change does, and why, in one to three sentences.> Ticket: \`<the path of the ticket's file>\`, or for the feature, the tickets it delivers, one line each: \`<ticket>\` <its title>.

**Tested:** <the tests that prove it, by kind and by what they cover>.

**Not run:** <each check or demo that could not run, and why>.

**Screenshots:** <one line per ticket that pushed some: \`<ticket>\`, then each image as \`![<name>](<its URL on the forge>)\`, from the branch and the files its latest handoff names>

**Left from the review:** <the findings the latest reviews left unfixed, those contested or deferred that no later review found again, then each reviewer that reviewed fewer files than it was given and each review handoff missing from the records, named as a gap in the review>.${optimise ? `\n\n${analysisTemplate(paths.features)}` : ''}
\`\`\`\`

${slots.forge.description}

Leave out the not run paragraph when every check and demo ran, the screenshots when no step's handoff names images it pushed to a branch, and the review paragraph when the review left nothing.${optimise ? `\n\n${ANALYSIS_RULES}` : ''}`,
)
