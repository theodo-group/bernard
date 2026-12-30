# Optimise

How the factory reads its own records and proposes changes to a project's overlay.

- **A human runs and reads it with**: [Suggest improvements](../recipes/operate.md#suggest-improvements-to-your-overlay-from-past-runs).
- **The figures of a step's profile**: [What the records hold](../observability.md#what-the-records-hold).
- **Its words**: _Optimise segment_, _Digest_, _Cause_ and _Follow-up_ in the [glossary](../glossary/pipeline.md).

## The segment and the pipeline

- The core ships the `optimise` segment, a `digest` command step then an `optimise` agent step, and the `optimise` pipeline that calls it (ADR-0055).
- A config that declares a segment or a pipeline of that name fails to load.
- The pipeline's upstream is two commands. `bernard optimise scope` writes `plan.md`, and `bernard optimise tickets` writes one ticket, `01`.
- Its ticket graph is the segment then `merge`, its downstream `sync` then `ready-for-review`, both endings with the `optimise` param.
- That graph has no `validate` or code review step. The `optimise` step runs the project's checks when it changed a file.
- It takes the default pipeline's base branch, one pull request per feature, and `decide-and-log`.
- Its `optimise` step may write `.factory/**`, the folders the team's harness renders, and each `optimise.json`. Each harness declares its folders.
- A graph of the project that calls the segment gets no scope from the core.

## Which features are analysed

- The digest reads the records through the records adapter. A feature that ended is analysed, whether its code is merged or not.
- A feature is left out when its `optimise.json`, on a base branch of `origin`, matches the schema. The base branches are those of all pipelines.
- A file that does not match counts as none. The working tree is never read for it.
- A feature of the pipeline named `optimise` or `dry-run` is left out, and so is one that has not ended.
- A feature whose record cannot be read, or holds steps its pipeline does not, is listed in `skipped`, unless it is already analysed.
- With no feature to analyse, the `optimise` step changes nothing and ends `passed`, follow-ups included.

## Causes

| Key | What counts, one each |
| --- | --- |
| `failure:<step>:<failureClass>` | A failed attempt, `unclassified` when it names no class |
| `review:<step>:<reviewer>:<category>[:<rule>]` | A share of a failed review attempt |
| `crash:<step>` | A crash |
| `exhausted:<step>` | A feature where the step ran out of failures on a ticket |
| `changes-requested:<step>` | A human's change request |
| `usage:<step>` | The usage lens, which the digest does not compute |

- A review step is one of the upstream or a ticket graph whose handoff is `code-review`, whatever its id.
- Its failed attempt is shared among the causes of its `blocking` and `major` findings, by their count, so its shares add up to 1.
- With no such finding, or no readable handoff, it counts by its failure class.
- A review cause has a `count`, the shares rounded to 2 decimals, its `attempts` and its `findings`.
- The digest keeps 20 causes, the highest `count` first, then the most features.
- A cause lists its features and `lastAt`, its last occurrence.
- The `optimise` prompt works from the digest's lists, and never reads the records from the remote again.

## Samples

- A cause holds 3 samples at most, the latest first, a review cause one. An `exhausted` cause holds none, nor does a failure with no error.
- A sample names its feature, its ticket and attempt when it has them, and its `record`: the attempt's `handoff.json` when a review, a crash or a failure has one, else the log line as `path:line`.
- Its `excerpt` is at most 160 characters of the error, finding or feedback. A review sample adds the finding's index and 80 characters of its `fix` at most.

## Step profiles

- `steps` holds one profile per step id, not per feature, the highest total duration first.
- They cover `profiled`: the features of `features` whose record holds at least one line with a model.

## Follow-ups

- The latest entry of each key, by `analysedAt`, is followed when its action is `changed` or `unproven`. Any other action ends it.
- It is followed from the entry's `since`, else from the last commit of a base branch that added or modified its `optimise.json`.
- Records of features already analysed are read only when there is a key to follow.
- It counts the ended features whose first line is after that date, analysed or not, without the `optimise` and `dry-run` pipelines'.
- `attempts` are the settled attempts of the key's step, and `occurrences` those of the key, one per attempt, not shared.
- `runsSince` counts the distinct `analysedAt` later than the entry's, among the files that match the schema.

| Verdict | When, checked in this order |
| --- | --- |
| `recurred` | The key occurred. Its occurrences join the causes, within the 20 |
| `expired` | `runsSince` is 3 or more, with under 3 attempts, or for a `usage` key |
| `resolved` | 3 attempts or more, never for a `usage` key |
| `pending` | Otherwise |

## What the `optimise` prompt decides

The handoff's schema holds two rules, and the rest is the prompt's alone:

- Each cause has its `rank` and `cost`, a `changed`, `issue` or `unproven` one its `tradeoff`, `expectedGain` and `watch`, a `fixed` one its `watch`.
- A major cause is never `none` for being minor, nor for the cap before 3 `changed` causes listed above it.

What the prompt asks:

- It reads `followUps` first, and records each key that is not `pending` in every file of the run.
- `resolved` ends `fixed`, `recurred` is acted on again, `expired` ends `none`. A `pending` key is left out of the file. In the handoff, one that is a cause of the digest ends `unproven`, `since` the date of its follow-up.
- It opens a sample's record only when the excerpt leaves the root cause open.
- A cause that a change to `.factory/` or the engine may have removed since `lastAt` is not changed again: `fixed` when its follow-up says `resolved`, else `unproven`.
- It ranks the live causes by lost attempts, then crashes, then change requests, by `count`. An `exhausted` cause costs nothing.
- The major causes are the first that add up to about 80% of the cost, the others minor (ADR-0055).
- It makes 3 changes a run at most, both lenses together. One minor cause is acted on, and only when none is major.
- A major cause ends `changed`, `issue`, `fixed` or `unproven`, and `none` only past the cap or once `expired`.
- It edits the overlay, never a core prompt, the engine or the project's code. A core step it cannot adapt is rebuilt in `pipelines.ts`.

### The usage lens

- It is skipped when `profiled` is empty, or when over half of the sessions' attempts hold no model.
- It ranks the steps by total duration, never by cost, with the same cut at about 80%.
- A step that passes first time and is slow or costly gets a cheaper model or a lower effort. One that keeps failing gets a stronger one.
- A step whose attempts mostly hold no usage is not challenged on its time.
- CPU time and peak memory are compared within one runner, platform and method only.

### A cause of the engine

- It is drafted in `optimise.json`, never filed: a headless step publishes nothing outward-facing (ADR-0055).
- The prompt searches the engine repository's open and closed issues first.
- An open issue gets an addition to its description, not a comment. A closed one gets a new issue that links it.

## The analysis and the pull request

- The run writes `optimise.json` in each analysed feature's folder, `{ analysedAt, causes }`, with the same `analysedAt` in all.
- Until they reach a base branch, their features are analysed again (ADR-0055).
- With the `optimise` param, the files are one commit, `chore(optimise)`, beside the overlay change.
- With it too, the description holds a ranking table, `Rank · Cause · Action · Cost`, with a row where the cut falls. It draws no Mermaid chart.
- A major cause has 1 to 5 red squares, its share of the highest cost of its lens, and a minor one a yellow square.
- Then a proposal per cause `changed` or `issue`, citing its evidence by record, never by a link to the forge.
- Then the follow-ups and the drafted issues.
- A description too long for the forge loses its minor rows first, then its proposals are shortened.

## Where it lives

- `packages/contracts/src/pipeline/core-pipelines.ts`: the segment, the pipeline and its scope.
- `packages/contracts/src/config/config-checks.ts`: the names a config may not declare.
- `packages/contracts/src/handoffs/optimise.ts`: the causes of the handoff and of `optimise.json`.
- `packages/contracts/src/core/prompts/optimise.ts`: what the step decides.
- `packages/contracts/src/core/prompts/prepare/analysis.ts`: the commit and the description.
- `packages/cli/src/optimise/`: the digest, the causes, the follow-ups, the profiles, the plan and the ticket.
- `packages/cli/src/records/remote-records.ts`: `optimise.json` on the base branches.

## Decisions

- [ADR-0055](../adr/0055-how-the-factory-suggests-its-own-improvements.md): a core segment and pipeline improve the overlay.
