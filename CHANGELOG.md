# Changelog

What each version of `@theodo/bernard` changes for the projects that use it, the latest first. After an upgrade, read the versions after the one you left, oldest first: follow the steps under _Upgrade_ in your `.factory/`, then see what is new under _Highlights_.

## 0.3.0-beta.0

### Upgrade

From 0.2.0. A step now carries its prompt: skills, slots and overrides written as Markdown files become TypeScript ([Prompts, slots and skills](https://github.com/theodo-group/bernard/blob/v0.3.0-beta.0/docs/overlay/prompts.md)). The [starter overlay](https://github.com/theodo-group/bernard/tree/v0.3.0-beta.0/fixtures/starters/github/.factory) shows the result.

1. End the features in progress first, or run them afresh after the upgrade: `bernard resume` refuses a record written before steps carried their prompt.
2. Move each `.factory/slots/<slot>.md` to `.factory/slots.ts`, and pass `slots` to `defineConfig`. The names stay the same. A `{{variable}}` becomes a value of the prompt's context:

   ```ts
   // before: .factory/slots/context.sources.md
   // - `{{harness.contextFile}}`: the conventions.

   // after: .factory/slots.ts
   import { fillSlots } from '@theodo/bernard/config'

   export const slots = fillSlots({
     context: { sources: ({ harness }) => `- \`${harness.contextFile}\`: the conventions.` },
   })
   ```

3. Move each skill of `.factory/skills/` and fragment of `.factory/fragments/` that a step uses to a prompt in `.factory/prompts/<name>.ts`: plain text, or `definePrompt` when it reads the project or takes params.
4. In `.factory/pipelines.ts`, give every step that ran a skill its prompt. The core's come from `@theodo/bernard/prompts`. A step that runs `codeReview()` lists its `subagents`. An ending on `report` is an agent step named `report`:

   ```ts
   // before
   plan: { interactive: true, onPass: 'tickets' },
   tickets: { skill: 'bugfix-tickets', onPass: 'DELIVER' },
   'code-review': { onPass: 'merge', onFail: 'apply-review' },

   // after
   plan: interactive(plan(), { description: 'Plan a feature with the developer.', onPass: 'tickets' }),
   tickets: agent(bugfixTickets(), { onPass: 'DELIVER' }),
   'code-review': agent(codeReview(), { onPass: 'merge', onFail: 'apply-review', subagents: coreReviewers }),
   ```

5. Declare the skills your developers call by hand in `.factory/skills.ts`, with `defineSkills`, and pass `skills` to `defineConfig`. `bernard sync` renders only these and the interactive steps': the core's `/code-review` goes away unless you declare it, as the starter does. Your agents of `.factory/agents/` become `defineAgent` subagents.
6. Remove `overrides` from the config. Fill a slot instead, or [give the step your own prompt](https://github.com/theodo-group/bernard/blob/v0.3.0-beta.0/docs/overlay/prompts.md#replace-a-core-prompt).
7. In your pipelines, rename `openQuestions` to `decisions`. Its values stay the same, but `block`, the default, now waits on each choice an agent logs as well as on what it could not settle. Set `decide-and-log` to go on without waiting.
8. Run `bernard sync`, which deletes the skills it no longer renders, then `bernard slots` to check what fills each slot.

### Highlights

- **Prompts in TypeScript**: typed params, with the slots, the harness and the project in reach, and checked when the config loads ([Write a prompt](https://github.com/theodo-group/bernard/blob/v0.3.0-beta.0/docs/overlay/prompts.md#write-a-prompt)).
- **`bernard slots`** lists every slot, what to put there and which steps read it. New slots include `tests.writing`, `ticket.sizing`, `tickets.documents`, `forge.description` and `decisionThreshold`.
- **Decisions**: agent steps record the choices the documents left open. Keep them all with `bernard resume --keep`, or change one with `--answer`, or do both in the viewer ([Confirm or change the decisions](https://github.com/theodo-group/bernard/blob/v0.3.0-beta.0/docs/recipes/operate.md#confirm-or-change-the-decisions-of-a-step)).
- **Features without tickets**: an upstream may end on `DONE`, for an audit or an analysis ([End the feature without tickets](https://github.com/theodo-group/bernard/blob/v0.3.0-beta.0/docs/overlay/pipeline.md#end-the-feature-without-tickets)).
- **Google Vertex AI** for Claude Code, on the local runner ([Run on Google Vertex AI](https://github.com/theodo-group/bernard/blob/v0.3.0-beta.0/docs/overlay.md#run-on-google-vertex-ai)).
- **The viewer** starts a run from your tracker's open issues, and filters the runs by who started them.
- **`ready-for-review`** takes an open draft pull request out of draft once it is green.
- **On Coder**, a run that ends undone stops its workspaces, and the image ships Claude Code, `gh` and `jq`: leave them out of your own Dockerfile.
