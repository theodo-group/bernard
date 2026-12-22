---
name: config
description: Change the repository's tooling config for a ticket, until the checks are green. Leaves the change uncommitted.
disable-model-invocation: true
---

Make the tooling config change the ticket asks for, within the request's `writeScope`, until the checks are green. Do not commit.

Write no ADR: only the `plan` step writes one. A decision that deserves one: return `blocked`, naming the decision.

When the request's `failures` sent the ticket back, give each finding of the `handoff.json` in its `handoffDir` a verdict, `fixed` or `contested` with a proof, and name that file in `findingsFrom`.
