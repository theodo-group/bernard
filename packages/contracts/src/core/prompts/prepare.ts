import { z } from 'zod'
import type { CoreContext } from '#contracts/core/slots.ts'
import { definePrompt } from '#contracts/prompt/prompt.ts'

export const prepare = definePrompt(
  z.strictObject({}),
  (
    _params,
    { slots, paths, project }: CoreContext,
  ) => `The change sits validated and reviewed in the working copy, uncommitted. The command step after yours pushes the branch and takes it to its target, \`baseBranch\` in the request (ADR-0056): \`bernard merge\` lands it, \`bernard ready-for-review\` opens or updates its pull request. The push and the target branch are the command's.

You run headless: nobody answers a question. Decide and log the decision, or return \`blocked\`.

1. **Commit.** Group what \`git status\` and \`git diff\` show into atomic commits that each build: Conventional Commits, the module as scope, the tests with the code they test. The \`optimise.json\` files of all the feature folders go together in one commit of their own, never one per feature: \`chore(optimise): record the analysis of <count> features\`. A clean tree with no commit beyond \`origin/<baseBranch>\` is a change that is empty, or landed already: go to step 4.
2. **Merge the target**, when the request's \`failures\` hold a \`conflict\`: the command met one. Run \`git fetch --no-tags --refmap= origin <baseBranch>\`, then \`git merge FETCH_HEAD\`, and resolve every conflicting file so that both sides' intent survives. Regenerate derived files, such as lock files. A conflict of \`bernard pull\`, the command of the \`sync\` segment, is with the branch's own copy on origin, where the tickets landed: fetch and merge the branch checked out instead of \`<baseBranch>\`. Never run a plain \`git fetch origin\`: the worktrees of the tickets share the refs it updates, and two at once collide.
3. **Check**, only after the merge of step 2: run the project's checks, fix what is red, and commit: the fix, and the merge. Without that merge, run no check: the \`validate\` step checked this change already, and CI checks it again.

${slots.checks.command}

4. **Describe**, when your handoff has a \`description\`: write it as [the description](#the-description) tells.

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

**Screenshots:** <one line per ticket that pushed some: \`<ticket>\`, then each image as \`![<name>](<its URL on the forge>)\`, from the branch and the files its handoff names>

**Left from the review:** <the findings left unfixed, then each reviewer that reviewed fewer files than it was given, named as a gap in the review>.

| Rank | Cause | Action | Cost |
| --- | --- | --- | --- |
| <🟥🟥🟥⬜⬜ for a major cause, 🟨 for a minor one> | \`<id>\` | <🔧 changed, 📝 issue, 📝 #<number>, ✅ fixed, ⏳ unproven or ⚪ none> | <cost> |
| — | cut at 80% | — | — |

🟥 major, scaled 1 to 5 · 🟨 minor · 🔧 changed in the overlay · 📝 issue drafted, or an addition to the description of issue #<number> · ✅ fixed · ⏳ unproven · ⚪ no action

#### <🔧 or 📝> \`<id>\`

<The root cause, in at most two sentences.>

> <a finding, quoted> — \`${paths.features}/<feature>/.pipeline/<ticket>/code-review-<n>/handoff.json\`, \`findings[<i>]\`
> <a second finding, quoted> — \`<its handoff.json path>\`, \`findings[<i>]\`

\`\`\`diff
<the diff to .factory/, cut to about 15 lines>
\`\`\`

**Trade-off:** <one line>. **Watch:** <one line>.

| Follow-up | Verdict | Since | Attempts | Occurrences |
| --- | --- | --- | --- | --- |
| \`<key>\` | <recurred, resolved, pending or expired> | <date> | <attempts> | <occurrences> |

**Drafted issues:** <each new issue's title and each addition's #<number>, with the \`optimise.json\` files that hold its body or addition>. A human files them.
\`\`\`\`

${slots.forge.description}

Leave out the not run paragraph when every check and demo ran, the screenshots when no step's handoff names images it pushed to a branch, and the review paragraph when the review left nothing. The table, its legend, the proposals, the follow-up table and the drafted issues come only after a step that ran the \`optimise\` prompt, from the latest handoff of that step in the directory next to your \`handoffDir\`, and of the \`digest\` step next to it; draw no Mermaid chart.

- The table: one row per entry of its handoff's \`causes\` that is a cause of the \`digest\` step's last handoff or a cause of the usage lens, keyed \`usage:<step>\`, in their order, leaving out the followed keys the handoff appends after them (the follow-up table shows those, with no bar and no row above the cut), each cell a few words. A major cause's bar holds 1 to 5 filled squares, its cost's share of the highest cost of its lens, rounded up, then empty ones to 5: the digest's \`count\` of the cause with the same \`key\` for the failures lens, the \`totalMs\` of its step for the usage lens. The row \`| — | cut at 80% | — | — |\` follows the last major cause.
- A proposal per cause that ends \`changed\` or \`issue\`, in the table's order: its \`summary\` in the feature's \`optimise.json\` gives the root cause. Quote up to two findings of its evidence (a review cause holds one, its sample), each cited by its \`handoff.json\` path in the feature's folder and its index in \`findings\`, never by a link to the forge; a cause with no findings quotes the excerpts of two samples, cited by their \`record\`. The diff is the change to \`.factory/\` the cause made; a drafted issue shows its title instead.
- The follow-up table: one row per entry of the \`followUps\` of the \`digest\` step's last handoff; leave it out when there is none.
- Leave out the drafted issues when none is drafted.
- When the description runs over what the forge keeps, leave out the minor rows first, then shorten the proposals.`,
)
