# Where an agent step's prompt comes from

Accepted · 2026-12-21

## Context

A step names a skill, and the orchestrator starts a session that runs it. `bernard sync` renders every skill from a template into the harness's folder, and the rendered files are committed (ADR-0003). A skill is the only way to hand a step its prompt, so every change to what a step is told goes through a template, a render and a commit.

That leaves little room to shape a prompt. A project that wants the same skill in a few shapes copies it, or declares variants the render expands into more skills, one name per shape. The prompt is text in a template, not a value the config can build, type or pass around. The config reads as a table of names, not as a program whose agent steps are calls.

The harnesses do not need a skill to run a step: each driver already hands the session a prompt of its own, a slash command on Claude Code and an instruction to read the skill on Copilot. Skills still serve humans, who invoke them in their harness, and interactive steps, which a human runs.

## Criteria

1. **Prompts composed in code**: a prompt is a value built with the language of the config, its parts typed and checked when the config loads.
2. **A step reads like a call**: an agent step shows what it runs and what it is given, so the config reads as a program.
3. **Every harness's step driver**: the prompt reaches the session on every harness that runs steps.
4. **Reviewable upgrades**: a reviewer sees what a core upgrade changes in the prompts.

## Options

- **The step names a rendered skill**, the current way. The prompt is a template (1), the step shows a name and not what it is given (2). Every driver runs it (3), and a core upgrade arrives as a diff of the rendered files (4).
- **Named variants, rendered.** The project names each shape of a skill and the render writes one skill per shape. The shapes are checked at the render, not composed in code (1), the step still shows only a name (2). Every driver runs them (3), and the diff of the rendered files stays (4).
- **Parameters passed to a skill at launch.** The step gives values to the skill it names, which the session receives. The values sit on the step (2), but the skill is still a template that only reads them (1). Each driver must learn to pass them (3), and the diff of the rendered files stays (4).
- **A prompt built in code, injected at launch.** The step carries its prompt, a value built in the config's language from typed parts (1), and reads as a call with its arguments (2). The driver resolves it for its harness and hands it to the session, as every driver already hands a prompt to its session (3). Nothing is rendered for it, so a core upgrade changes the prompts with no rendered diff: a reviewer reads the core's source and changelog instead (4).

## Comparison

| Option | 1. Composed in code | 2. Reads like a call | 3. Every driver | 4. Reviewable upgrades |
| --- | --- | --- | --- | --- |
| The step names a rendered skill | 🔴 | 🔴 | 🟢 | 🟢 |
| Named variants, rendered | 🟠 | 🔴 | 🟢 | 🟢 |
| Parameters passed to a skill at launch | 🔴 | 🟢 | 🟠 | 🟢 |
| A prompt built in code, injected at launch | 🟢 | 🟢 | 🟢 | 🟠 |

🟢 meets · 🟠 partly, or at a cost · 🔴 fails · ⚪ not discussed

## Decision

A prompt built in code, injected at launch: the only option that meets the first two criteria, the ones that come first, at the cost of the rendered diff of a core upgrade.

- **An agent step carries its prompt**, as a call in the graph, beside what it hands off and how it routes. Every agent step names its prompt: none is found by the step's name.
- **A prompt is a value with typed parameters**, or plain text. Its parameters are checked when the config loads.
- **The harness resolves a prompt at launch**, from what the harness and the project give it, and hands it to the session.
- **A step names the subagents it may start**, and the driver gives them to that session only.
- **An interactive step carries its prompt too**, with the description of the skill a human runs. Where a prompt is written decides where it goes: an agent step's to its session, an interactive step's to a rendered skill of the step's name, which only a human calls.
- **Skills are rendered only for humans**, from the interactive steps and from the skills a project declares for its developers. The render keeps that job and loses the agent steps'.
- **A run records the parameters a step's prompt was given**, not its text, which the code holds.
- **The graph stays declared.** A pipeline written as an imperative program, whose calls the orchestrator would replay on a resume, is a later decision.

## Consequences

- The config states what each agent step runs and with what values, and a typo in a value fails before a run.
- A change to a step's prompt needs no sync. Sync shrinks to the skills a human or an interactive step runs, their subagents and the harness's settings.
- A core upgrade no longer shows its prompts as a diff in the project: a reviewer reads the core's source or its changelog.
- No step names an entry of `skills`: that list holds only what developers call by hand, and a headless prompt has no reason to be in it.
- Two interactive steps of the same name share one skill, so two that differ fail the config's load.
- A harness that cannot give a session its own subagents gets them inlined in the prompt, or refuses the step.
- The run-time data of a step, its ticket and failures, can later reach the prompt as it reaches the session today.
- Supersedes ADR-0003, whose rendered, committed output now covers only the skills.
