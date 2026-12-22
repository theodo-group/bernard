# Core content

Everything in `core/` is written once, in a harness-neutral format. `bernard sync` renders it into the native files of the project's harness (ADR-0003).

## Layout

```
core/
├── skills/<name>/SKILL.md   # one folder per skill, with its supporting files
├── agents/<name>.md         # one file per agent
├── fragments/<name>.md      # shared text, included with {{> name}}
└── coder/template/          # the reference Coder template, pushed by `bernard run`, not rendered
```

## Templates

Every `.md` file is a Handlebars template, rendered in strict mode with HTML escaping off. Any other file, such as a script, is copied verbatim.

| Expression | Renders as |
|---|---|
| `{{project.name}}` | The project name, from the overlay config. |
| `{{project.language}}` | The language of deliverables: feature documents, review findings, PR text. |
| `{{paths.features}}` | The root folder of feature documents. |
| `{{paths.scratch}}` | A git-ignored folder for working files, such as review bundles. |
| `{{harness.name}}` | `claude-code`, `pi` or `copilot`. |
| `{{harness.skillsDir}}` | Where rendered skills live: `.claude/skills`, `.pi/skills` or `.github/skills`. |
| `{{harness.subagentTool}}` | The tool that launches a subagent: `Agent`, `subagent` or `task`. |
| `{{harness.contextFile}}` | The project's instruction file: `CLAUDE.md`, or `AGENTS.md` on Pi and GitHub Copilot. |
| `{{#slot "area.name"}}default{{/slot}}` | An extension point. The overlay replaces the default with `.factory/slots/area.name.md`. |
| `{{> name}}` | Includes the fragment `name`. |

The render fails on an unknown variable, an unknown fragment, or an overlay slot file that matches no slot. Write a literal `{{` as `\{{`.

Slot names are lowercase and dotted: `<area>.<what>`, such as `review.detectors`. A slot can appear in several templates, and the overlay fills it once for all of them.

The slots the core declares:

| Slot | What the overlay puts there | Used by |
|---|---|---|
| `context.sources` | The documents that hold the project's standards, ADRs and glossary. | `implement`, `validate`, `apply-review`, the reviewers |
| `checks.command` | The command that runs the project's checks. | `implement`, `validate`, `code-review`, `apply-review`, `prepare`, `ci-fix`, `optimise`, the steps of the maintenance graphs |
| `ticket.format` | Where a ticket's file lives, and where it states its goal, scope and acceptance criteria. | `implement`, `validate`, `apply-review` |
| `feature.documents` | Which documents a feature has, where they are, and which parts of them to read. | `tickets`, `implement`, `validate`, `apply-review` |
| `feature.closes` | The line of the feature's pull request that closes the feature's issue. | `prepare` |
| `feature.screenshots` | The paragraph of the feature's pull request that shows the screenshots its tickets took, and where they come from. | `prepare` |
| `review.detectors` | The defect families a detector guarantees. | the reviewers |
| `review.generated` | The trees the project generates from a source it also commits, comma-separated, so the review bundle lists them without content. | `code-review` |
| `review.<dimension>.criteria` | The criteria of one reviewer: `quality`, `security-bugs`, `tests`. | `review-<dimension>` |

`ticket.format` is temporary: it exists while the core's `tickets` skill does not write the ticket and the core does not know the ticket format.

## Skill frontmatter

```yaml
---
name: code-review              # required: lowercase letters, digits and hyphens; matches the folder
description: …                 # required: what it does and when to use it, at most 1024 characters
disable-model-invocation: true # only a human or the orchestrator can invoke it; required on a skill a step runs
argument-hint: "[base-ref]"    # optional: shown by Claude Code, ignored by Pi and GitHub Copilot
---
```

No other field is portable between the harnesses. Never write `$ARGUMENTS`: the harnesses append the invocation's arguments after the skill body.

## Agent frontmatter

```yaml
---
name: review-quality             # required, matches the file name
description: …                   # required, at most 512 characters (Pi's limit)
tools: [read, grep, find, bash]  # optional allowlist
model: balanced                  # optional tier: fast | balanced | deep
---
```

Tool names are neutral and mapped per harness:

| Neutral | Claude Code | Pi | GitHub Copilot |
|---|---|---|---|
| `read` | `Read` | `read` | `read` |
| `write` | `Write` | `write` | `edit` |
| `edit` | `Edit` | `edit` | `edit` |
| `bash` | `Bash` | `bash` | `execute` |
| `grep` | `Grep` | `grep` | `search` |
| `find` | `Glob` | `find` | `search` |
| `ls` | `Glob` | `ls` | `search` |

On Claude Code, the tiers map to `haiku`, `sonnet` and `opus` unless the overlay sets `models.claudeCode`. On Pi, a tier is emitted only when the overlay maps it in `models.pi`; otherwise the agent runs on the session's model. GitHub Copilot does the same with `models.copilot`.

## Writing rules

- Write in English. Text meant for deliverables is written in `{{project.language}}`.
- Name no client, no project and no external tool. Tools go behind ports (ADR-0004), and project specifics go into slots.
- Use no harness-specific syntax: no `$ARGUMENTS`, no `` !`cmd` `` injection, no `${CLAUDE_*}` variables.
- Reference a skill's supporting files by their path relative to the skill folder.
