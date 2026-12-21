---
name: upgrade-dependencies
description: Upgrade the vulnerable dependencies a maintenance ticket lists, by the smallest step. Leaves the change uncommitted.
disable-model-invocation: true
---

Upgrade the vulnerable dependencies the ticket lists.

- Take the smallest upgrade that resolves the advisories, within the same major when there is one.
- Upgrade the direct dependency that brings the vulnerable one. Force a version only when no upgrade resolves it.
- Remove a dependency nothing uses.
- Add no dependency, silence no advisory, and change only the code an upgrade breaks.
- A criterion is met when the package manager's audit no longer reports its advisories.

{{> maintenance-ticket}}
