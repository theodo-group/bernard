import { definePrompt, z } from '@theodo/bernard/config'
import type { CoreContext } from '@theodo/bernard/prompts'

export const uiReview = definePrompt(
  z.strictObject({}),
  (
    _params,
    { paths }: CoreContext,
  ) => `The request's \`feature\` is named after an issue of \`theodo-group/bernard\`: \`issue-331\` is the issue #331. The ticket is in \`${paths.features}/<feature>/tickets/\`.

You run headless: nobody answers a question. Decide and log the decision, or return \`blocked\`.

You change no file outside \`tmp/ui-review/\`. The \`code-review\` lane reviews the code: you review the pages.

1. Read the ticket, \`packages/viewer/README.md\`, and the diff of the ticket, \`git diff $(git merge-base origin/<baseBranch> HEAD)\` with its untracked files. Read the shots of the ticket: the \`shots\` of the latest \`apply-review\` handoff that carries any, \`handoff.json\` in the \`apply-review-<n>\` directory next to your \`handoffDir\` with the highest \`n\`; else those of the latest \`implement\` handoff, in its \`implement-<n>\` directory. They are the pages the ticket claims it changed.
2. List the pages the diff changes: the routes of \`packages/viewer/src/\` it touches, and the routes that render a component or a style it touches. A changed page with no shot is a finding, its \`shot\` being the page's route.
3. Shoot the shots:
   - \`pnpm --filter @bernard/viewer build\`.
   - Empty \`tmp/ui-review/\` of its PNGs, and write the \`shots\` to \`tmp/ui-review/shots.json\`.
   - \`node packages/viewer/screenshots/shoot.ts --shots tmp/ui-review/shots.json --out tmp/ui-review/\`, on the recorded run of \`fixtures/viewer-run/\`.

   A shoot that exits non-zero: \`failed\`, with the failure class \`shoot-failed\` and its message. A state the ticket shows that the fixture lacks is not worked around: it is a finding asking the ticket to add that state to \`fixtures/viewer-run/\`.
4. Read each PNG and judge it, starting from the rules of \`packages/viewer/README.md\`:
   - **A state is never told by a color alone**: a shape, a label or an icon tells it too (§ Bernard).
   - **Only \`transform\` and \`opacity\` animate**: read the CSS and the Tailwind classes of the diff for a \`transition\` or an \`animation\` on any other property.
   - **\`prefers-reduced-motion\` is honored**: a new animation holds still under it. The shots run with \`reducedMotion: 'reduce'\`, so motion shows in the CSS of the diff, not in the PNG.
   - **The page reads**: nothing is cut off, overlapping or empty, the text is legible against its background, and the state the ticket claims is the one on the shot.
   - **It fits the rest of the viewer**: HeroUI components, Tailwind tokens, no hard-coded color the theme has a token for.
5. Hand off the names of the shots you judged in \`shots\`, the paths of their PNGs under \`tmp/ui-review/\` in \`screenshots\`, and each defect in \`findings\`, with its \`shot\`, the \`criterion\` it breaks, a \`summary\`, the \`evidence\` and a \`severity\`: \`blocking\` for a broken or unreadable page or a broken rule of the README, \`major\` for a changed page with no shot, a state the fixture lacks or a state the shot does not show, \`minor\` for a page that reads but does not fit the rest of the viewer, \`nit\` for taste.

\`failed\` with the failure class \`ui-findings\` when a finding is \`blocking\` or \`major\`. \`passed\` otherwise, with the \`minor\` and \`nit\` findings in the handoff. A ticket that changed no page passes with empty \`shots\` and \`screenshots\`.`,
)
