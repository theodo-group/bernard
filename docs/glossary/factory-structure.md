# Factory structure

**Core**:
The shared, versioned factory that every project consumes: prompts, slots, subagents, pipeline and orchestrator.
_Avoid_: framework, base, toolkit

**Overlay**:
Everything a project adds to or changes in the core. It is owned by the project and lives in its repo.
_Avoid_: plugin, addon, customization

**Port**:
A capability the core needs from the outside world (tracker, forge, runner, records, telemetry), named without naming a tool.
_Avoid_: integration, connector

**Records port**:
The port that stores and reads the **Records** of the runs: it appends a line and the files of an attempt, reads a record, lists the features and tickets that have one, and clears a feature's for a fresh run (`adapters.records`). Its adapter `branch` keeps them on the `bernard/records` branch of the project's remote, one clone per feature on the machine that runs `bernard run`; its adapter `mongodb` keeps them in two collections of a MongoDB database.
_Avoid_: store, database layer

**Adapter**:
The implementation of a port for one specific tool, such as Jira for the tracker or GitLab for the forge.
_Avoid_: plugin, connector

**Local Coder**:
The Coder that the Coder adapter starts in Docker on the developer's machine, the `bernard-coder` container at http://localhost:7080, for a runner with `local: true`.
_Avoid_: demo Coder, dev Coder

**Local runner**:
The runner adapter that runs every step on the developer's machine, the feature and each ticket in a git worktree of the project's checkout. Not the Local Coder, which still runs each step in a Coder workspace.
_Avoid_: worktree runner, machine runner

**Prompt**:
The instructions of an agent step's session, an interactive step, a skill or a subagent: plain text, or a value `definePrompt` builds from its typed params and its context (the slots, the harness, the project and its paths). A run records its params, never its text (ADR-0078). The core's are exported from `@theodo/bernard/prompts`, and a project writes its own in `.factory/`.
_Avoid_: skill (for what an agent step runs), template, override

**Slot**:
A named text the prompts share, such as `checks.command` or `tests.writing`, which a prompt reads from its context. The core declares its own in `coreSlots`, each with a default or `required()`; a project fills them once, with `fillSlots` in `.factory/slots.ts`, and declares its own in `ownSlots` (ADR-0079). A value is text, or a function of the prompt's context.
_Avoid_: fragment, partial, hook, placeholder

**Skill**:
Instructions a developer calls in their harness by name, which `bernard sync` renders into the harness's files: a description and a prompt, with the subagents it lists. It comes from an entry of `skills`, or from an interactive step, which carries its prompt and gives the skill its name. Only humans run skills: an agent step's prompt goes to its session.
_Avoid_: command, skill variant, skill group

**Subagent**:
A session that a step's or a skill's session may launch, with its own prompt, tools and model tier, declared with `defineAgent`, such as the core's three reviewers, `coreReviewers`. An agent step lists its own in `subagents`, which the driver gives to that session only; a skill's are rendered with it.
_Avoid_: agent (alone), helper, reviewer skill

**Sync hook**:
The Claude Code hook that `bernard sync` writes into a project, which syncs the generated files again after each edit of the overlay, and does nothing where the factory is not installed.
_Avoid_: watcher, auto-sync, mirror

**Harness**:
The coding agent that runs the factory for a project: Claude Code, Pi or GitHub Copilot. A project has one, the _team's harness_, which the generated files are written for; a developer's local config may run the sessions of their machine on another that reads those files.
_Avoid_: agent, runtime, IDE

**Documentation site**:
The factory's own README, guides, vocabulary and ADRs, rendered as a website that the package ships and `bernard view` serves under `/docs/`, next to the run viewer.
_Avoid_: wiki, docs portal
