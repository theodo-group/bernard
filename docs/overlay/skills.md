# Skills and slots

Make the core's skills and agents work your way. Fill a slot first; add a skill when the core has none; replace one last.

**I want to…**

- [tell the skills about my project](#slots), with a slot
- [add a skill, an agent or a fragment](#skills-agents-and-fragments)
- [replace a core skill](#overrides)

## Slots

A slot is a named place in a core skill or agent. Write `.factory/slots/<slot>.md`, and it replaces the slot's default:

```md
`pnpm check`, which runs the linter, the type-checker and the unit tests.
```

That is `checks.command.md`. A file whose name matches no slot fails the sync.

| Slot | What you put there | Default |
|---|---|---|
| `checks.command` | The command that runs your checks. | The one your `CLAUDE.md` or `AGENTS.md` documents. |
| `context.sources` | The documents that hold your standards, ADRs and glossary. | `CLAUDE.md` or `AGENTS.md`, `README.md`, and what they reference. |
| `feature.documents` | Which documents a feature has, where, and which parts to read. | The documents in the feature's folder that the ticket refers to. |
| `ticket.format` | Where a ticket's file lives, and where it states its goal, scope and acceptance criteria. | `<features>/<feature>/tickets/<ticket>-*.md` |
| `feature.closes` | The line of the feature's pull request that closes the feature's issue when it merges, such as `Closes #<feature>`. | None: the description closes no issue. |
| `feature.screenshots` | The paragraph of the feature's pull request that shows the screenshots its tickets took, after the template's other paragraphs and before the drafted issues. | None: the description shows no screenshot. |
| `review.generated` | The trees your project generates from a source it also commits, comma-separated, so the review bundle lists them without content. | None: the bundle carries every touched file. |
| `review.detectors` | A table of the defect families a tool guarantees, so the reviewers leave them to it. | No detector: the reviewers judge every family. |
| `review.quality.criteria` | What the quality reviewer checks: shape, letter and names. | Documented architecture, ADRs, canonical patterns, module depth, the code style, the glossary's canonical terms, vague words. |
| `review.security-bugs.criteria` | What the security, bug and performance reviewer checks and hunts. | Validation, authorization, injection, secrets, error leakage, absent values, boundaries, dates, numbers, state, errors, concurrency, slowness. |
| `review.tests.criteria` | What the test reviewer judges. | Tautologies, assertions, titles, one scenario per branch, cases that matter. |

- **`review.*.criteria`** replaces the whole default list: copy it from the core agent and edit it, rather than starting blank ([recipe](../recipes/review-and-skills.md#give-a-reviewer-your-own-criteria)).
- **`ticket.format`:** the issues [Bernard creates](tracker.md#let-bernard-create-the-tickets-issues) read their description in the default folder. Move the files, and the descriptions are empty.
- A slot file is a template: [core/README.md](../../core/README.md#templates) lists its variables, and the skills that read each slot.

## Skills, agents and fragments

Put a skill in `.factory/skills/<name>/SKILL.md`, and the sync adds it to the project. An agent goes in `.factory/agents/`, a fragment in `.factory/fragments/`. [core/README.md](../../core/README.md) gives their format.

> [!IMPORTANT]
> A skill a step runs must set `disable-model-invocation: true`: only the orchestrator starts a step.

The core ships the delivery skills. Your overlay provides the others the pipeline runs: those of the upstream steps.

| Core skill | What it does |
|---|---|
| `tickets` | Splits the feature into tickets the size of a pull request, one per architectural change. |
| `implement`, `validate` | Write the ticket's code, then check it. |
| `code-review`, `apply-review` | Review it with three agents, then fix what they found. |
| `prepare` | Makes the commits, and the pull request's description when the step's handoff asks for one. |
| `ci-fix` | Fixes a red CI. |
| `maintenance-tickets` | Picks what the [maintenance](../recipes/maintenance.md) fixes, one ticket per ticket graph. |
| `upgrade-dependencies`, `address-comments`, `improve-app`, `improve-tests` | Fix one kind of upkeep each. |
| `report` | Ends a graph that lands no code. |

<details>
<summary>Organise your skills in folders</summary>

Use [skill groups](../glossary/factory-structure.md), at any depth:

```
.factory/skills/
├── planning/
│   └── bugfix-tickets/SKILL.md
├── delivery/
│   └── prepare/SKILL.md
└── deploy/SKILL.md
```

- A folder holding a `SKILL.md` is a skill, and the walk stops there: its subfolders are its files (`scripts/run.mjs`).
- A `README.md` in a skill, at any depth, is for the people who read the overlay: it is never rendered.
- Any other folder is a group, which the walk goes into; a loose file or an empty folder in a group is ignored.
- A skill's name is its own folder's name: a group never shows in the config, the lock, a step's `skill` or the rendered output. The same name twice is an error naming both paths.
- Overriding matches by name whatever the group: `delivery/prepare/` overrides the core's `prepare`.

</details>

<details>
<summary>Do I need my own <code>tickets</code> skill?</summary>

- Not for several graphs: the core's routes each ticket from the descriptions of [the graphs](pipeline.md#the-delivery-graphs).
- To give one pipeline its own, set a `skill` on its [`tickets` step](pipeline.md#the-tickets-step).

</details>

## Overrides

Prefer a [slot](#slots): it keeps the rest of the core skill up to date. When none covers the change, replace the whole item, and say why:

```ts
overrides: [
  { kind: 'skill', name: 'prepare', reason: "Commits follow the team's own convention." },
],
```

- `kind` is `skill`, `agent` or `fragment`. Your version goes in the overlay, under the same name ([recipe](../recipes/review-and-skills.md#replace-a-core-skill)).
- The sync fails on a replacement you did not declare, and on a declared one you did not provide.
- When the core changes an item you override, `bernard sync` warns you to review your version: the lock keeps a hash of it.
