# Prompts, slots and skills

Make the core's prompts work your way. Fill a slot first; write a prompt when the core has none; rebuild a core graph to swap one of its prompts last.

**I want to…**

- [tell the prompts about my project](#slots), with a slot
- [run my own prompt in a step](#write-a-prompt)
- [let a step launch subagents](#subagents)
- [give my developers a skill](#skills)
- [replace a core prompt](#replace-a-core-prompt)

## Slots

A slot is a named text the core's prompts share ([ADR-0079](../adr/0079-how-a-project-adapts-the-cores-prompts.md)). Fill it in `.factory/slots.ts`, which `factory.config.ts` takes as its `slots`, and every prompt that reads it follows:

```ts
import { fillSlots } from '@theodo/bernard/config'

export const slots = fillSlots({
  checks: { command: '`pnpm check`, which runs the linter, the type-checker and the unit tests.' },
  context: {
    sources: ({ harness }) => `- \`${harness.contextFile}\`: the conventions.\n- \`docs/adr/\`: the decisions.`,
  },
})
```

A value is text, or a function of the prompt's context: `slots`, `harness`, `forge`, `project` and `paths`. Your editor completes the names, and describes each slot.

`bernard slots` lists each slot with what to put there, the steps, subagents and skills of your config that read it, and the start of its text. `bernard slots checks.command` shows one whole, with its default.

**Check it worked:** the config loads. A key no slot has, or a `required()` slot left out, fails the load and names the slot.

| Slot | What you put there | Default |
|---|---|---|
| `checks.command` | The command that runs your checks. | The one your `CLAUDE.md` or `AGENTS.md` documents. |
| `context.sources` | The documents that hold your standards, ADRs and glossary. | `CLAUDE.md` or `AGENTS.md`, `README.md`, and what they reference. |
| `feature.documents` | Which documents a feature has, where, and which parts to read. | The documents in the feature's folder that the ticket refers to. |
| `feature.closes` | The line of the feature's pull request that closes its issue when it merges, such as `Closes #<feature>`. | None: the description closes no issue. |
| `forge.description` | How your forge shows an image in a pull request's description, and where it cuts one. | The image URL of GitHub or GitLab, and the 4,000 characters of Azure DevOps. |
| `ticket.format` | Where a ticket's file lives, and where it states its goal, scope and acceptance criteria. | `<features>/<feature>/tickets/<ticket>-*.md` |
| `ticket.sizing` | When `tickets` splits a feature into several tickets. | One ticket, unless a part needs another graph or too many layers. |
| `tickets.documents` | What `tickets` reads before it splits the feature. | The feature's documents in its folder. |
| `tests.writing` | How `implement` and `apply-review` write a test. | Exact values, telling inputs, the cases a criterion implies, one behaviour per test. |
| `review.contract` | What the three reviewers share: their scope, the proof of a finding, its severity and their report. | The core's, which reads `review.detectors` and `context.sources`. |
| `review.detectors` | A table of the defect families a tool guarantees, so the reviewers leave them to it. | No detector: the reviewers judge every family. |
| `review.generated` | The trees your project generates from a source it commits, comma-separated: the review bundle lists them without content. | None: the bundle carries every touched file. |
| `review.quality.criteria` | What the quality reviewer checks: shape, letter and names. | Architecture, ADRs, canonical patterns, module depth, code style, the glossary's terms. |
| `review.security-bugs.criteria` | What the security, bug and performance reviewer checks and hunts. | Validation, authorization, injection, secrets, absent values, boundaries, state, slowness. |
| `review.tests.criteria` | What the test reviewer judges. | Tautologies, assertions, titles, one scenario per branch, cases that matter. |
| `decisionThreshold` | Which decisions every agent step logs in its outcome, and which it takes without logging them. | What the request and documents left open and another person would choose otherwise or want to know; never what a rule settles, or a cheap detail. |
| `maintenance.ticket` | The steps a session follows to deliver a maintenance ticket. | Read the ticket, fix each criterion, run the checks until they are green. |
| `hygiene.reading` | How the hygiene steps read the files of their list, and what they hand off. | In batches, each file whole, in the order of the list. |
| `hygiene.rules.app` | What is worth a change in the app code. | Security, performance and stability: small fixes that keep the architecture. |
| `hygiene.rules.tests` | What is worth a change in the tests. | Repeated setup, data a factory could build, tests that check nothing. |

- **Extend a default rather than copy it:** `coreSlots` of `@theodo/bernard/prompts` holds every default, so `` tests: { writing: (ctx) => `${coreSlots.tests.writing}\n- Use our factories.` } `` keeps the core's text as it changes. A default that is a function takes the context: call it with `ctx`.
- **`ticket.format`:** the issues [Bernard creates](tracker.md#let-bernard-create-the-tickets-issues) read their description in the default folder. Move the files, and the descriptions are empty.
- [packages/contracts/src/core/slots/](../../packages/contracts/src/core/slots/) holds every default, and [the core's prompts](../../packages/contracts/src/core/prompts/) show which reads each slot.

## Write a prompt

An agent step runs a prompt: a core one, or your own ([ADR-0078](../adr/0078-where-an-agent-steps-prompt-comes-from.md)). Your own is plain text, as long as it reads nothing:

```ts
// .factory/prompts/measure.ts
export const measure = `Answer the ticket's question with a measure, and commit nothing.`

// .factory/pipelines.ts
measure: agent(measure, { onPass: 'report' }),
```

A prompt that takes params, or reads the slots and the project, comes from `definePrompt`: the Zod schema of its params, and a function that writes its text:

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
- A `definePrompt` prompt is called, `implement()`, even with no params; plain text is not. A forgotten `()` fails the load, at the step.
- The text is written when the session starts, so a change to a prompt needs no `bernard sync`. A run records the params, never the text.
- Your own slots, declared with `defineSlots` in `ownSlots` of the config, are filled like the core's, with `fillSlots({ … }, ownSlots)`. `required()` declares one with no default.

## Subagents

A step names the subagents its session may launch, declared with `defineAgent`:

```ts
'code-review': agent(codeReview(), { onPass: 'merge', onFail: 'apply-review', subagents: coreReviewers }),
```

- `defineAgent({ name, description, tools, model, prompt })` declares one: `tools` are neutral (`read`, `grep`, `find`, `bash`, `write`…), `model` a tier.
- Claude Code gets them as `--agents`, for that session only. Copilot gets them inlined in the prompt.
- `coreReviewers` are the three reviewers the core's `codeReview` launches: `reviewQuality`, `reviewSecurityBugs` and `reviewTests`.

## Skills

A skill is what a developer calls in their own harness. Declare it in `.factory/skills.ts`, which `factory.config.ts` takes as its `skills`, and `bernard sync` renders it, with the subagents it lists:

```ts
import { defineSkills } from '@theodo/bernard/config'
import { codeReview, coreReviewers } from '@theodo/bernard/prompts'

export const skills = defineSkills({
  'code-review': { description: 'Review the current change.', prompt: codeReview(), subagents: coreReviewers },
})
```

Where you write a prompt decides where it goes:

| Prompt of | Reaches |
|---|---|
| An agent step, `agent(…)` | Its session, at launch. Nothing is rendered. |
| An [interactive step](steps.md#work-with-a-human-in-their-harness), `interactive(…)` | A rendered skill of the step's name, which only a human calls. |
| `skills` | A rendered skill of its key, for your developers and, by default, the model. |

The fields of a skill in `skills`:

| Field | Default | Meaning |
|---|---|---|
| `description` | required | What the skill does and when to call it: the model reads it to choose it. |
| `prompt` | required | Its instructions: a prompt, or plain text. |
| `subagents` | none | The subagents it launches, rendered with it. |
| `argumentHint` | none | The arguments the harness hints after its name, such as `[base-ref]`. |
| `disableModelInvocation` | `false` | `true` lets only a developer call it. |

- A prompt that only an agent step runs does not belong in `skills`: it would be rendered for nobody.
- It renders them in the harness's files, `.claude/skills/` on Claude Code, and lists them in `factory.lock.json`.

## Replace a core prompt

Prefer a [slot](#slots): the rest of the core's prompt stays up to date. When none covers the change, give the step your prompt:

- In a graph you declare, write `agent(myPrepare(), …)` in place of the core's.
- In a core segment, declare one of its name that spreads its export, and give the step your prompt ([recipe](../recipes/review-and-prompts.md#replace-a-core-prompt)).
- The core's pipelines, `optimise` and `maintenance`, cannot be declared again: their slots are how you change them.

> [!WARNING]
> A prompt you write whole is yours: no warning tells you when the core's changes. Read the core's changelog when you upgrade.
