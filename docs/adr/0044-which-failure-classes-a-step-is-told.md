# Which failure classes a step is told

Accepted · 2026-11-09

This amends ADR-0012.

## Context

ADR-0012 lets a step return a failure class, an open string the project defines, and the overlay routes it. The session is never told which classes its step's `onFail` routes apart, so it invents its own: a class the overlay spells `checks-red` and the session spells `tests-red` silently takes the default route.

## Criteria

1. **One source of truth**: a class is written in one place, not kept in step between several.
2. **The route is the one meant**: a session names the class the overlay routes, not a near miss.
3. **The record replays**: a resumed feature runs on what it started with (ADR-0020), with nothing pinned besides the pipeline.
4. **Classes fit the project** (ADR-0012): the core imposes no vocabulary.

## Options

- **Open strings (ADR-0012 as written).** Fails 2: nobody tells the session the classes.
- **The skill declares its classes in its `failures` frontmatter.** `bernard sync` checks `onFail` against them, the lock records them, the record pins them, and an undeclared class at runtime blocks the ticket. Meets 2, but a class lives in the skill, the overlay and the lock (1), and the classes need their own pinning in the record (3). An unrouted declared class behaves as the default route anyway.
- **The answer schema lists the classes, next to `handoffs`.** A typo is caught by the answer check, but the classes still sit apart from `onFail` (1) and need pinning (3).
- **The step's `onFail` keys are its classes.** The orchestrator tells the session, in its request, the classes its step's `onFail` routes apart. Meets 1: the route is the declaration. Meets 2: the session is told exactly the routed names. Meets 3: the pipeline is already pinned. Meets 4.

## Comparison

| Option | 1. One source | 2. Route meant | 3. Replays | 4. Project classes |
| --- | --- | --- | --- | --- |
| Open strings | 🟢 | 🔴 | 🟢 | 🟢 |
| Skill frontmatter | 🔴 | 🟢 | 🟠 | 🟢 |
| Answer schema | 🟠 | 🟢 | 🟠 | 🟢 |
| `onFail` keys | 🟢 | 🟢 | 🟢 | 🟢 |

🟢 meets · 🟠 partly, or at a cost · 🔴 fails · ⚪ not discussed

## Decision

The step's `onFail` keys are its classes: one place, already pinned. A ticket step's request carries `failureClasses`, the keys of its `onFail` map but `default` and the orchestrator's own `out-of-scope-write`. The session's instructions ask it to name the one that fits, or a free label when none does.

## Consequences

- A class the step returns that its `onFail` does not route takes the default route, as in ADR-0012. It still shows in the attempt history.
- A typo in an `onFail` key is not caught by the sync: the session is told the mistyped name, ahead of the name its skill's text uses, so the route still works under that name.
- An `onFail` key is kebab-case, as it goes into the session's instructions.
- A skill's text may name classes no graph routes: they are labels until an overlay routes them.
