# Factory structure

**Core**:
The shared, versioned factory that every project consumes: skills, agents, pipeline and orchestrator.
_Avoid_: framework, base, toolkit

**Overlay**:
Everything a project adds to or changes in the core. It is owned by the project and lives in its repo.
_Avoid_: plugin, addon, customization

**Skill group**:
A folder of the overlay's `skills/` that organises skills, at any depth, such as `skills/planning/bugfix-tickets/`. Only the loader knows it: the config, the lock, the steps and the rendered output stay flat, and a skill's name is its own folder's name.
_Avoid_: category, namespace, package

**Port**:
A capability the core needs from the outside world (tracker, forge, docs, runner, telemetry), named without naming a tool.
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

**Slot**:
A named place in a core skill where an overlay injects project content. It carries default content that applies when the overlay leaves it empty.
_Avoid_: hook, placeholder

**Override**:
The declared replacement of a whole core skill or agent by an overlay.
_Avoid_: fork, patch

**Sync hook**:
The Claude Code hook that `bernard sync` writes into a project, which syncs the generated files again after each edit of the overlay, and does nothing where the factory is not installed.
_Avoid_: watcher, auto-sync, mirror

**Harness**:
The coding agent that runs the factory for a project: Claude Code, Pi or GitHub Copilot. A project has one, the _team's harness_, which the generated files are written for; a developer's local config may run the sessions of their machine on another that reads those files.
_Avoid_: agent, runtime, IDE

**Documentation site**:
The factory's own README, guides, vocabulary and ADRs, rendered as a website that the package ships and `bernard view` serves under `/docs/`, next to the run viewer.
_Avoid_: wiki, docs portal
