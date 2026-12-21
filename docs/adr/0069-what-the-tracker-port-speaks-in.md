# What the tracker port speaks in

Accepted · 2026-12-02

## Context

The tracker port came with its first adapter, Jira Cloud (ADR-0004), and ADR-0038 places each adapter in a folder of its own (it names ADR-0035 for the tracker, but ADR-0035 is about how the package is published). The port spoke in Jira's terms: the config mapped each tracker event to one status name, `reachableStatuses` checked the names against a workflow, `move` took a status, `isKey` knew one key shape (`DATA-12`), and `create` and `link` carried an issue type and a link type. GitHub issues do not fit: an issue has a number, not a project-prefixed key, and it moves by setting fields of a Projects (v2) board, several at once, each a single select with its own options. It has an issue type but no link type, only _blocked by_.

## Criteria

1. **The core names no tool's vocabulary**: ADR-0004 keeps tool names out of the core; a status or a link type is one tool's word.
2. **A second adapter costs one folder**: ADR-0038: an adapter is a folder plus one case in `bin.ts`, with no change to the capabilities.
3. **A bad mapping is refused at startup**: a status or a field that does not exist must fail before the run, naming each, not on the first move.
4. **Jira keeps its behaviour**: the existing adapter, its config and its messages stay as they are.

## Options

- **The port keeps statuses, and GitHub fits into one string.** A GitHub status would be a `Status: Dev team, Team progress: In progress` string the adapter parses back into fields. The core still names a tool's word (1), and the string is a format to keep in step by hand (2, 3).
- **The port speaks in tracker events, and each adapter owns its statuses.** The core says `started`, `inReview`, `blocked` or `done` (1). The adapter reads its own `statuses` and `create` from its config section, checks them in `checkStatuses()` and throws one `ConfigError` naming each bad mapping (3), and a new adapter adds a folder and a config member (2). Jira keeps its mapping, its check and its message, moved into its adapter (4).
- **One status config for all adapters, as a map of field to option.** Jira would take a one-field map: a change to its config and to the docs for a tool that did not ask for it (4), and a status that is a field of one tool still reaches the core (1).

## Comparison

| Option | 1. Core names no tool | 2. One folder | 3. Startup refusal | 4. Jira unchanged |
| --- | --- | --- | --- | --- |
| Statuses kept, a string for GitHub | 🔴 | 🔴 | 🟠 | 🟢 |
| Events in the port, statuses in the adapters | 🟢 | 🟢 | 🟢 | 🟢 |
| One field-to-option config for all | 🔴 | 🟠 | 🟢 | 🔴 |

🟢 meets · 🟠 partly, or at a cost · 🔴 fails · ⚪ not discussed

## Decision

The port speaks in tracker events, and each adapter owns its statuses. This reshapes the port of ADR-0004 and moves status ownership into the adapters:

- `keyOf(value)` replaces `isKey`: it gives the canonical key of a value, or none. Jira gives `DATA-12`; GitHub gives `#331` for `331` or `#331`. `featureOf(key)` names the feature of a key: `data-12`, `issue-331`.
- `checkStatuses()` replaces `reachableStatuses`: the adapter checks its own mapping, and throws a `ConfigError` naming each bad one. `project.ts` calls it once, before anything else.
- `move(key, event)` replaces `move(key, status)`: it resolves to a description of what it set, or to nothing for an event the adapter maps to nothing. The mirror's trace keeps its `status` field, filled from that description.
- `create` and `link` carry no `issueType` nor `linkType`: the adapter reads them from its own config. Jira reads both, GitHub reads the issue type and always links _blocked by_.
- The config's `tracker` member is a union on `type`: `jira` with a status per event, `github` with a field-to-option map per event. `createTracker` hands the adapter its `statuses` and `create`.
- The key a run records is the canonical one: `bernard run 331` and `bernard run '#331'` record `#331`, and a `trackerKey` that a `tickets` step returns is rewritten to it.

## Consequences

- A future tracker (GitLab issues, Linear) adds a folder in `adapters/`, a case in `bin.ts` and a config member, and touches no capability.
- The core can no longer assume a tracker's status is one string: what a move set is a description for the trace.
- A config written for the Jira tracker keeps its shape. The `github` shape is another, and a project that switches trackers rewrites its `statuses`.
- `checkStatuses()` is the adapter's to keep honest: a mapping it does not check fails at the first move, as a warning.
