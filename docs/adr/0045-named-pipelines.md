# Named pipelines

Accepted · 2026-11-09

## Context

A repo runs different kinds of work, such as features, bugfixes or an optimiser, each with its own upstream steps and ticket graphs. ADR-0015 gave the config one `pipeline`, and ADR-0043 put the segments inside its `delivery`, so a second kind of work needed a second repo or a second config.

## Criteria

1. **One repo, several pipelines**: each kind of work has its own upstream steps, graphs and gates.
2. **Explicit choice** (CLAUDE.md): a run never picks a pipeline the user did not name or the config did not default.
3. **Shared chains written once**: a segment (ADR-0043) is callable from every pipeline.
4. **The record replays**: a resumed feature runs on what it started with (ADR-0020), and the humans can tell which pipeline it ran.
5. **Simple**: the orchestrator keeps receiving one pipeline.

## Options

- **One pipeline (ADR-0015 as written).** Fails 1.
- **One config per pipeline.** A second `.factory/` or a flag naming a config file. Meets 5, but the overlay, the skills and the segments are duplicated (3), and a run names no pipeline in its record (4).
- **Named pipelines in one config, segments global, a default.** `pipelines: { <name>: … }`, top-level `segments`, `bernard run --pipeline <name>`. `run` resolves the pipeline before it starts the feature (5). Meets 1 and 3. Meets 2 if the default is declared, never implied. Meets 4 if the record keeps the name beside the pipeline.
- **A pipeline per ticket graph.** Fails 5: upstream steps are the feature's, not a ticket's.

## Comparison

| Option | 1. Several pipelines | 2. Explicit | 3. Shared segments | 4. Replays | 5. Simple |
| --- | --- | --- | --- | --- | --- |
| One pipeline | 🔴 | 🟢 | 🟢 | 🟢 | 🟢 |
| One config per pipeline | 🟢 | 🟢 | 🔴 | 🔴 | 🟢 |
| Named pipelines | 🟢 | 🟢 | 🟢 | 🟢 | 🟢 |
| A pipeline per graph | 🟠 | 🟢 | 🟢 | 🟢 | 🔴 |

🟢 meets · 🟠 partly, or at a cost · 🔴 fails · ⚪ not discussed

## Decision

Named pipelines in one config, with global segments and a declared default.

- **A project names its pipelines**, each with its own upstream steps and ticket graphs, and one may be the default. A run names its pipeline or takes the default, and never picks one that neither says.
- **A project that declares none gets the core's**, which is then the default. One that declares any is explicit, even with a single one.
- **The segments are the config's**, not a pipeline's: every pipeline calls them, and each pipeline is checked on its own against that pool.
- **The record keeps the pipeline and its name.** The name is a label for humans: no step is routed on it. A resume takes the pipeline from the record, never from the caller.

## Consequences

- The saved pipeline is self-contained: it holds the segments, so a record replays with no second source.
- The orchestrator receives one pipeline and does not know there are others.
- A segment no pipeline calls is allowed.
