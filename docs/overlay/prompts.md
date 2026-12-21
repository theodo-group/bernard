# Prompts, slots and skills

Make the core's prompts work your way. Fill a slot first; write a prompt when the core has none; rebuild a core graph to swap one of its prompts last.

**I want to…**

- [tell the prompts about my project](#slots), with a slot
- [run my own prompt in a step](#write-a-prompt)
- [let a step launch subagents](#subagents)
- [give my developers a skill](#skills)
- [replace a core prompt](#replace-a-core-prompt)

## Slots

A slot is a named text the core's prompts share ([ADR-0079](../adr/0079-how-a-project-adapts-the-cores-prompts.md)). Fill it in `slots` of `.factory/factory.config.ts`, and every prompt that reads it follows:

```ts
slots: {
  checks: { command: '`pnpm check`, which runs the linter, the type-checker and the unit tests.' },
  context: {
    sources: ({ harness }) => `- \`${harness.contextFile}\`: the conventions.\n- \`docs/adr/\`: the decisions.`,
  },
},
```

A value is text, or a function of the prompt's context: `slots`, `harness`, `project` and `paths`.

**Check it worked:** the config loads. A key no slot has, or a `required()` slot left out, fails the load and names the slot.

| Slot | What you put there | Default |
|---|---|---|
| `checks.command` | The command that runs your checks. | The one your `CLAUDE.md` or `AGENTS.md` documents. |
| `context.sources` | The documents that hold your standards, ADRs and glossary. | `CLAUDE.md` or `AGENTS.md`, `README.md`, and what they reference. |
| `feature.documents` | Which documents a feature has, where, and which parts to read. | The documents in the feature's folder that the ticket refers to. |
| `feature.closes` | The line of the feature's pull request that closes its issue when it merges, such as `Closes #<feature>`. | None: the description closes no issue. |
| `ticket.format` | Where a ticket's file lives, and where it states its goal, scope and acceptance criteria. | `<features>/<feature>/tickets/<ticket>-*.md` |
| `ticket.sizing` | When `tickets` splits a feature into several tickets. | One ticket, unless a part needs another graph or too many layers. |
| `tickets.documents` | What `tickets` reads before it splits the feature. | The feature's documents in its folder. |
| `tests.writing` | How `implement` and `apply-review` write a test. | Exact values, telling inputs, the cases a criterion implies, one behaviour per test. |
| `review.generated` | The trees your project generates from a source it commits, comma-separated: the review bundle lists them without content. | None: the bundle carries every touched file. |
| `review.detectors` | A table of the defect families a tool guarantees, so the reviewers leave them to it. | No detector: the reviewers judge every family. |
| `review.quality.criteria` | What the quality reviewer checks: shape, letter and names. | Architecture, ADRs, canonical patterns, module depth, code style, the glossary's terms. |
| `review['security-bugs'].criteria` | What the security, bug and performance reviewer checks and hunts. | Validation, authorization, injection, secrets, absent values, boundaries, state, slowness. |
| `review.tests.criteria` | What the test reviewer judges. | Tautologies, assertions, titles, one scenario per branch, cases that matter. |
| `maintenance.ticket`, `hygiene.*` | How the [maintenance](../recipes/maintenance.md)'s steps read and fix. | The core's. |

- **Extend a default rather than copy it:** `coreSlots` of `@theodo/bernard/prompts` holds every default, so `` tests: { writing: (ctx) => `${coreSlots.tests.writing}\n- Use our factories.` } `` keeps the core's text as it changes. A default that is a function takes the context: call it with `ctx`.
- **`ticket.format`:** the issues [Bernard creates](tracker.md#let-bernard-create-the-tickets-issues) read their description in the default folder. Move the files, and the descriptions are empty.
- [packages/contracts/src/core/slots/](../../packages/contracts/src/core/slots/) holds every default, and [the core's prompts](../../packages/contracts/src/core/prompts/) show which reads each slot.

## Write a prompt

An agent step runs a prompt: a core one, or one you write with `definePrompt`, from the Zod schema of its params and a function that writes its text ([ADR-0078](../adr/0078-where-an-agent-steps-prompt-comes-from.md)):

```ts
// .factory/prompts/triage.ts
import { definePrompt, z } from '@theodo/bernard/config'
import type { CoreContext } from '@theodo/bernard/prompts'

export const triage = definePrompt(
  z.strictObject({ label: z.string() }),
  ({ label }, { slots, project }: CoreContext) =>
    `Triage the issues of ${project.name} labelled ${label}.\n\nRun the checks: ${slots.checks.command}`,
)
```

Then call it in a step of `.factory/pipelines.ts`:

```ts
triage: agent(triage({ label: 'bug' }), { onPass: 'tickets', model: 'fast' }),
```

- The params are checked when the config loads: `triage({ label: 3 })` fails before a run.
- Plain text is a prompt too: `agent('Write the release notes of the feature.', { onPass: 'DONE' })`.
- The text is written when the session starts, so a change to a prompt needs no `bernard sync`. A run records the params, never the text.
- Your own slots, declared with `defineSlots` in `ownSlots` of the config, are filled in `slots` like the core's. `required()` declares one with no default.

## Subagents

A step names the subagents its session may launch, declared with `defineAgent`:

```ts
'code-review': agent(codeReview(), { onPass: 'merge', onFail: 'apply-review', subagents: coreReviewers }),
```

- `defineAgent({ name, description, tools, model, prompt })` declares one: `tools` are neutral (`read`, `grep`, `find`, `bash`, `write`…), `model` a tier.
- Claude Code gets them as `--agents`, for that session only. Copilot gets them inlined in the prompt.
- `coreReviewers` are the three reviewers the core's `codeReview` launches: `reviewQuality`, `reviewSecurityBugs` and `reviewTests`.

## Skills

A skill is what a developer calls in their own harness, or what an [interactive step](steps.md#work-with-a-human-in-their-harness) runs. Declare it in `skills` of the config, and `bernard sync` renders it, with the subagents it lists:

```ts
skills: {
  plan: {
    description: 'Plan a feature with the developer, in its `plan.md`.',
    prompt: plan(),
    disableModelInvocation: true,
  },
  'code-review': { description: 'Review the current change.', prompt: codeReview(), subagents: coreReviewers },
},
```

| Field | Default | Meaning |
|---|---|---|
| `description` | required | What the skill does and when to call it: the model reads it to choose it. |
| `prompt` | required | Its instructions: a prompt, or plain text. |
| `subagents` | none | The subagents it launches, rendered with it. |
| `argumentHint` | none | The arguments the harness hints after its name, such as `[base-ref]`. |
| `disableModelInvocation` | `false` | `true` lets only a developer call it. |

- `bernard sync` renders only these skills and their subagents: an agent step needs none.
- It renders them in the harness's files, `.claude/skills/` on Claude Code, and lists them in `factory.lock.json`.

## Replace a core prompt

Prefer a [slot](#slots): the rest of the core's prompt stays up to date. When none covers the change, give the step your prompt:

- In a graph you declare, write `agent(myPrepare(), …)` in place of the core's.
- In a core segment, declare one of its name that spreads its export, and give the step your prompt ([recipe](../recipes/review-and-prompts.md#replace-a-core-prompt)).
- The core's pipelines, `optimise` and `maintenance`, cannot be declared again: their slots are how you change them.

> [!WARNING]
> A prompt you write whole is yours: no warning tells you when the core's changes. Read the core's changelog when you upgrade.
