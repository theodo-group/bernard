# Named pipelines

Accepted, amended by ADR-0055 and ADR-0061 · 2026-11-09

This amends ADR-0015 and ADR-0043.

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

The config holds `pipelines`, by kebab-case name, and an optional `defaultPipeline`. The `segments` move to the config's top level: every pipeline calls them, and each pipeline is validated on its own against that pool. `bernard run` takes `--pipeline <name>`, else uses `defaultPipeline`, and fails listing the declared pipelines when neither names one. A config that declares no `pipelines` gets the core's pipeline, named `default` and the default; one that declares them is explicit, even with a single one.

The `start` line of the feature's record keeps the pipeline's name beside the pipeline itself, and the trace's `run.pipeline` carries it. Amended by ADR-0061: the trace's first line, which carried the pipeline's name, is now `run.pipeline`. Nothing routes on the name: it is a label for humans and the viewer. `bernard resume` takes no `--pipeline`: the record names it.

## Consequences

- `pipeline` and `pipeline.delivery.segments` are gone from the config, with no shim: no project consumes them yet.
- The saved pipeline stays self-contained: it holds the segments its graphs call, so a record replays with no second source.
- `bernard pipeline` draws every pipeline, each under its name, or the one `--pipeline` names. `bernard sync` renders the skills of every pipeline and warns on drift of the default delivery when any pipeline differs from it.
- A segment no pipeline calls is allowed.
