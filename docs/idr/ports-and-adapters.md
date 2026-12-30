# Ports and adapters

How the factory reaches the tools that differ from one project or machine to another, and how it reads their JSON.

- **A project configures it in**: [The overlay](../overlay.md#config), whose table links each adapter's guide.
- **The packages' boundaries**: [Contributing](../../CONTRIBUTING.md#layout).
- **Its words**: _Port_ and _Adapter_ in the [glossary](../glossary/factory-structure.md).

## The ports

| Port | Adapters | Chosen by |
| --- | --- | --- |
| Forge ([IDR](branches-and-pull-requests.md#the-forge)) | `github`, `gitlab`, `azure-devops` | `adapters.forge` |
| Runner | `local`, `coder` | `adapters.runner` |
| Run host, where `bernard run` goes on | `local`, `coder` | `adapters.runner` |
| Supervisor of a step's process | `none`, `tmux` | the runner's `supervisor` |
| Records ([IDR](records-and-resume.md)) | `branch`, `mongodb` | `adapters.records` |
| Run mirror, which copies a workspace's runs for `bernard view` | `coder`, or none | `adapters.runner` |
| Telemetry | `jsonl`, `branch` | `adapters.telemetry` |
| Tracker | `jira`, `github`, `asana`, or none | `adapters.tracker` |
| Auditor of a lockfile | `npm`, `pnpm` | the lockfile's name, unless `maintenance.audit` |

- What the runner does for a [write scope](write-scope.md) and for a [feature's branch](branches-and-pull-requests.md) is stated there.
- A harness is no adapter folder: each is a package of its own (ADR-0002).

## Where an adapter lives

- The CLI's adapters are in `packages/cli/src/adapters/<tool>/`, one folder per outside tool (ADR-0038).
- The default `jsonl` telemetry adapter is in `packages/telemetry/`, beside its port.
- The `none` supervisor names no tool, and sits beside its port.
- What several adapters share stays beside the port, such as the `tmux` run host of `local` and `coder`.
- A capability of the CLI never imports one of its adapters, and an adapter never imports another one. A lint rule holds both, and tests are exempt.
- The `jsonl` adapter, an export of its package, is outside that rule: the `branch` one builds on it.
- Git, and the sign-ins of `gh` and `claude`, are behind no port: capabilities run those tools themselves.

## Wiring

- Only the entry point, `bin.ts`, wires adapters. A command receives the factories, so a test passes a fake (ADR-0038).
- A records, telemetry, tracker or forge type that `bin.ts` leaves unwired fails to compile.
- An adapter's credentials come from the environment or the tool's own sign-in, never from the overlay (ADR-0004). The local Coder's admin password is kept in a file of the factory's own.
- How a variable is declared and kept out of the records is in [Secrets](records-and-resume.md#secrets).

## The tracker port

- The factory names four events, `started`, `inReview`, `blocked` and `done`, and no status of a tool (ADR-0069).
- Each adapter owns what an event sets, from `adapters.tracker.statuses`. What issues it creates comes from `adapters.tracker.create`.

| Method | What the adapter does |
| --- | --- |
| `keyOf` | Gives the canonical key a value names, or none, with no I/O |
| `featureOf` | Names the feature of a key |
| `read`, `exists`, `open` | Reads an issue, says whether it is one of the project's, lists the open ones |
| `checkStatuses` | Checks its own mapping, and throws one `ConfigError` for what does not fit the tool |
| `move` | Applies an event, and resolves to a description of what it set, or to nothing for an unmapped event |
| `create`, `link` | Creates a ticket's issue, and records that one blocks another |

- `bernard run` checks the mapping before the run records or traces anything.
- A run records the canonical key, and the key a `tickets` step returns is rewritten to it.
- The moves of one issue run one at a time, in order. The description of a move is the `status` of its trace line.
- What a move, a failed one and a resume do is in [When an issue moves](../overlay/tracker.md#when-an-issue-moves).

## JSON from outside

- What the factory reads back, from a file, a session or a tool, is parsed by a Zod schema, with no `x is T` guard built on it (ADR-0040).
- The schemas of a run's own data are in `@bernard/contracts`. Those of one tool's output are beside the code that calls it.
- `parseJson` parses a text against its schema, and its error names the source and the field.
- A line that may not parse, of a trace or a session log, is skipped or kept as text.
- No schema checks the tracker adapters' API answers or a harness's settings file, read field by field, nor the answers of the viewer's API, which its page takes as typed.
- An issue key, id or name that a tracker's answer lacks is an error naming the field and the call, never the text `undefined`.

## Where it lives

- `packages/cli/src/bin.ts`: the wiring.
- `packages/cli/src/runners/`, `forges/`, `records/`, `trackers/`: the runner, forge and records ports, and what adapters share.
- `packages/cli/src/maintenance/advisory.ts`: the auditor port.
- `packages/contracts/src/tracker.ts`: the tracker port and its config.
- `packages/telemetry/src/telemetry.ts`: the telemetry port.
- `packages/cli/src/adapters/`: the adapters.
- `packages/contracts/src/json.ts`: `parseJson`.
- `biome.json`: the import boundaries.

## Decisions

- [ADR-0004](../adr/0004-how-the-core-uses-external-tools.md): external tools behind ports.
- [ADR-0038](../adr/0038-where-adapters-live.md): a folder per tool, and a lint rule.
- [ADR-0040](../adr/0040-how-json-from-outside-is-validated.md): Zod schemas at each boundary.
- [ADR-0069](../adr/0069-what-the-tracker-port-speaks-in.md): the tracker port speaks in events.
