# Where a step's reviewers run

Accepted · 2026-10-15

## Context

In one existing factory, Workflow phase agents were themselves subagents, and a subagent can't spawn subagents: its review phase ended up reviewing alone and signing for all its reviewers. Claude Code's headless mode runs subagents in the background by default: a review then answered before its reviewers were done, and answered again once they were.

## Criteria

1. **Auditable review**: a branch that returned nothing, or covered less than its share, must show instead of passing for a clean one.
2. **Simple over complex**: running a step's fan-out in the orchestrator took a parallel state, relaunch counters, a preparation step and a merge step, and agents started as sessions, which each harness supports in its own way.
3. **Answers once its reviewers are done**: with background subagents, the session answers before its subagents finish.
4. **Context economy**: steps would lose the context economy subagents give.
5. **Maintained on Pi**: Pi's official `subagent` extension is an example, not a maintained package.

## Options

- **The orchestrator runs a step's fan-out, one session per branch.** The previous version of this ADR, built and run end to end before being dropped. It gave each reviewer an exact cost and a crash retry of its own, for a parallel state, relaunch counters, a preparation step and a merge step in the orchestrator, and agents started as sessions, which each harness supports in its own way (2). The reports already make the review auditable: simple over complex.
- **The step's own fan-out, in foreground subagents.** The step's skill launches each branch as a subagent, waits for all of them, and merges what they return into the step's handoff; the orchestrator runs steps, not the branches inside one (2). Each reviewer writes its report, and the merged handoff says what each one covered (1). The subagents run in the foreground, so the session ends once it has the step's outcome (3), and they save the step's context (4). On Pi, they come from the `pi-subagents` extension, at a version pinned by each core release (5).
- **No subagents.** Steps would lose the context economy subagents give (4).
- **Background subagents.** The session answers before its subagents finish (3).
- **Pi's official `subagent` example extension.** It is an example, not a maintained package (5).

## Comparison

| Option | 1. Auditable | 2. Simple | 3. Answers when done | 4. Context economy | 5. Maintained on Pi |
| --- | --- | --- | --- | --- | --- |
| The orchestrator runs the fan-out | 🟢 | 🔴 | ⚪ | ⚪ | ⚪ |
| Foreground subagents in the step | 🟢 | 🟢 | 🟢 | 🟢 | 🟢 |
| No subagents | ⚪ | ⚪ | 🟢 | 🔴 | 🟢 |
| Background subagents | ⚪ | ⚪ | 🔴 | 🟢 | ⚪ |
| Pi's `subagent` example extension | ⚪ | ⚪ | ⚪ | 🟢 | 🔴 |

🟢 meets · 🟠 partly, or at a cost · 🔴 fails · ⚪ not discussed

## Decision

The step's own fan-out, in foreground subagents. A fan-out that belongs to one step, such as the code reviewers, runs inside that step's session: its skill launches each branch as a subagent, waits for all of them, and merges what they return into the step's handoff. The orchestrator runs steps, not the branches inside one. The loops between steps, such as validate back to implement or code-review back to apply-review, stay in its graph (ADR-0015). Skills also use subagents to save context when delegating is a judgment call: exploring code, digging into the legacy, summarizing a large document. On Pi, subagents come from the `pi-subagents` extension, at a version pinned by each core release.

The subagents run in the foreground, so the session ends once it has the step's outcome. The Claude Code driver turns background tasks off (`CLAUDE_CODE_DISABLE_BACKGROUND_TASKS`).

What makes a review auditable is its files, not its sessions: each reviewer writes its report, and the merged handoff says what each one covered, so a branch that returned nothing, or covered less than its share, shows instead of passing for a clean one. The session's stream also gives each subagent's status, tokens and duration.

Our steps are top-level sessions (ADR-0005), so their skills can spawn subagents.

## Consequences

- One step is one session, one cost and one log; its subagents' work is in them.
- A step's skill launches its subagents once; re-running a review is a loop of the graph, bounded by the step's failure budget (ADR-0015). See ADR-0034.
- Revisit if a harness runs subagents unreliably, or if a project needs each reviewer's exact cost.
