# Core content

`core/` holds the files the package ships beside the engine: the scripts the core's prompts run, and the reference Coder template. The core's prompts, slots and subagents are TypeScript, in [packages/contracts/src/core/](../packages/contracts/src/core/), which projects import as `@theodo/bernard/prompts` (ADR-0078, ADR-0079).

## Layout

```
core/
├── scripts/build-bundle.mjs   # the review bundle the code-review prompt builds with `bernard review-bundle`
└── coder/template/            # the reference Coder template, pushed by `bernard run`

packages/contracts/src/core/
├── core.ts                    # the module `@theodo/bernard/prompts`
├── prompts/<name>.ts          # one core prompt per file, from `definePrompt`
├── slots.ts, slots/<area>.ts  # `coreSlots`: the slots and their defaults
├── slots/descriptions.ts      # what to put in each slot
├── fill-slots.ts              # `fillSlots`, which a project's `.factory/slots.ts` calls
└── agents/review/<name>.ts    # the three reviewers, from `defineAgent`, gathered in `coreReviewers`
```

## The prompt's context

A prompt writes its text from its params and its context, typed `CoreContext` for the core's slots:

| Field | What it holds |
|---|---|
| `slots` | Every slot, filled by the project or left to its default. |
| `project.name`, `project.language` | The project's name, and the language of deliverables: feature documents, review findings, PR text. |
| `paths.features`, `paths.scratch` | The root folder of feature documents, and a git-ignored folder for working files, such as review bundles. |
| `harness.name` | `claude-code`, `pi` or `copilot`. |
| `harness.skillsDir` | Where rendered skills live: `.claude/skills`, `.pi/skills` or `.github/skills`. |
| `harness.subagentTool` | The tool that launches a subagent: `Agent`, `subagent` or `task`. |
| `forge.imageUrl` | The URL that shows an image of a branch in a pull request's description, absent when none is known. |
| `forge.descriptionLimit` | The characters past which the forge cuts a description, absent when it keeps a long one. |
| `harness.contextFile` | The project's instruction file: `CLAUDE.md`, or `AGENTS.md` on Pi and GitHub Copilot. |

## Slots

A slot is a lowercase, dotted key, `<area>.<what>`, such as `review.detectors`. Several prompts may read one, and the project fills it once for all of them. Its default is text, or a function of the context; `required()` declares one with none.

Each core slot has a one-line description, written three times: in `slots/descriptions.ts`, which `bernard slots` prints, as the comment of the slot in the `CoreSlots` type beside it, which an editor shows, and in [the guide's table](../docs/overlay/prompts.md#slots). A test fails when they differ.

`bernard slots` lists each slot with the steps, subagents and skills of a project that read it: it writes each prompt's text and notes what it reads, so no table of readers is kept by hand.

## Subagent tools

A subagent's `tools` are neutral, and mapped per harness:

| Neutral | Claude Code | Pi | GitHub Copilot |
|---|---|---|---|
| `read` | `Read` | `read` | `read` |
| `write` | `Write` | `write` | `edit` |
| `edit` | `Edit` | `edit` | `edit` |
| `bash` | `Bash` | `bash` | `execute` |
| `grep` | `Grep` | `grep` | `search` |
| `find` | `Glob` | `find` | `search` |
| `ls` | `Glob` | `ls` | `search` |

Its `model` is a tier. On Claude Code, the tiers map to `haiku`, `sonnet` and `opus` unless the overlay sets `models.claudeCode`; on Pi and GitHub Copilot, a skill's subagent's tier needs a model in `models.pi` or `models.copilot`, which the config load checks. A step's subagents are not checked: on GitHub Copilot, they run on the harness's default model, whatever their tier.

## Writing rules

- Write in English. Text meant for deliverables is written in `project.language`.
- Name no client, no project and no external tool. Tools go behind ports (ADR-0004), and project specifics go into slots.
- Read the harness from the context, never by name: `harness.contextFile`, `harness.subagentTool`. Use no harness-specific syntax: no `$ARGUMENTS`, no `` !`cmd` `` injection, no `${CLAUDE_*}` variables.
