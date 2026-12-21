# What the core is built for

Superseded by ADR-0070 · 2026-10-05

## Context

The practice's projects migrate legacy applications.

## Criteria

1. **Built for migrations**: the practice's projects migrate legacy applications.
2. **No indirection without a user**: a project without a legacy, a new build, runs the same core without the legacy analysis.

## Options

- **A generic delivery core plus a "migration pack".** A project without a legacy, a new build, runs the same core without the legacy analysis, so the pack would be a layer of indirection with no user (2).
- **The core as the migration factory.** The core implements the migration flow end to end, for the practice's projects, which migrate legacy applications (1). A new build runs the same core without the legacy analysis, and leaves the legacy slots to their defaults (2).

## Comparison

| Option | 1. Built for migrations | 2. No indirection |
| --- | --- | --- |
| A generic core plus a migration pack | 🟢 | 🔴 |
| The core as the migration factory | 🟢 | 🟢 |

🟢 meets · 🟠 partly, or at a cost · 🔴 fails · ⚪ not discussed

## Decision

The core as the migration factory. So the core implements the migration flow end to end: legacy analysis, PRD, migration plan, then automated delivery up to the merge. Anything tied to one legacy technology (COBOL, a 4GL, a legacy Java or PHP stack…) lives in adapters, and anything tied to one project lives in its overlay. If a build ever needs the core without its migration content, that content can be extracted into a pack then, through the same slots overlays use.

## Consequences

- The core names no client, no project and no Theodo-internal tool (see ADR-0004), so a client could one day keep running the factory under their own name.
- The core is written in English. The language of deliverables (PRD, plan, PR) is a project parameter.
- A new build chooses its own steps before the tickets, without the legacy analysis, and leaves the legacy slots to their defaults.
