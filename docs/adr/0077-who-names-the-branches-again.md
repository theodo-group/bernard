# Who names the branches, again

Accepted · 2026-12-02

## Context

ADR-0022 rejected a configurable template for branch names: no project asked for one (ADR-0013). One has now. A forge's push rule, such as GitLab's `^(feat|fix|…)(/[a-zA-Z0-9._-]+)*$`, refuses `ticket/<feature>-<ticket>`: a ticket's records and pull request never reach the remote. The names already came from one place, so the template touches no caller.

## Criteria

1. **A forge's rule accepts the names**: a push that the remote refuses loses the ticket's work for the team.
2. **A consumer**: a setting without a project that needs it is dead weight (ADR-0013).
3. **Derived patterns stay simple**: the glob that finds a feature's named branch, the slug read back from a branch and the guard of the push scripts must not need a regex per template.
4. **Nothing changes by default**: a project that sets nothing sees the names of today.

## Options

- **Keep the fixed names.** A project behind such a rule cannot run the factory (1).
- **A free-form template per kind of branch.** Any rule can be met (1), but each derived pattern needs a regex and ambiguous matches (3).
- **A template per kind, ending on its placeholder.** The feature template holds `{feature}` and ends with `{slug}`, the ticket's holds `{feature}` and ends with `{ticket}`: every derived pattern is a prefix (1, 3). Both default to today's names (4). The load refuses templates whose two kinds could be taken for one another.

## Comparison

| Option | 1. The rule accepts | 2. A consumer | 3. Simple patterns | 4. Same by default |
| --- | --- | --- | --- | --- |
| The fixed names | 🔴 | ⚪ | 🟢 | 🟢 |
| A free-form template | 🟢 | 🟢 | 🔴 | 🟢 |
| A template ending on its placeholder | 🟢 | 🟢 | 🟢 | 🟢 |

🟢 meets · 🟠 partly, or at a cost · 🔴 fails · ⚪ not discussed

## Decision

A template ending on its placeholder. The overlay sets `branches: { feature, ticket }` in its config, with the defaults `feat/{feature}-{slug}` and `ticket/{feature}-{ticket}`.

- The unnamed feature branch (ADR-0029) is the feature template cut at `{slug}`, its trailing `-`, `.`, `_` and `/` trimmed.
- The config's load refuses a template without its placeholders, with one not last or doubled, one that renders no name git takes for a branch, two kinds that collide (`feat/{feature}-{slug}` with `feat/{feature}-{ticket}`), and a records branch that clashes with the leading folder of either.
- One module of the contracts names every branch, and the orchestrator, the runners, the records and the viewer take it from the config: no literal name is left outside the defaults.
- A run in flight keeps looking for the old names: change the templates between features, as the records branch.

This amends ADR-0022: its fourth option now has a consumer. It amends ADR-0029: `feat/<feature>[-<slug>]` is the default of a template.

## Consequences

- A project behind a push rule sets `feat/{feature}.{ticket}` and its ticket branches reach the remote.
- Branches named under the old defaults are not migrated (the project's stage).
- The demo's app sets both templates, and `demo/scripts/branch-names.sh` shows a push rule refusing the old name.
