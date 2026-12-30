# What steps hand off to each other

Accepted · 2026-10-05

## Context

Each step produces documents for humans (Markdown, with validated frontmatter) and a handoff: an object validated by a Zod schema, carrying everything the orchestrator and later steps act on (ids of stories, tickets and acceptance criteria, dependencies, results, open questions, document paths).

## Criteria

1. **Reliable facts for the machine**: parsing Markdown that a model wrote and a human edited is brittle.
2. **Humans edit Markdown**: with the PRD as typed data, PMs would have to edit YAML.

## Options

- **Data first: the PRD as typed data, Markdown as a generated view.** PMs would have to edit YAML (2).
- **Typed handoffs alongside the documents.** Each step produces documents for humans in Markdown (2), and a handoff validated by a Zod schema, carrying everything the orchestrator and later steps act on (1).
- **Strictly structured Markdown, parsed with Zod.** Parsing Markdown that a model wrote and a human edited is brittle (1).

## Comparison

| Option | 1. Reliable facts | 2. Humans edit Markdown |
| --- | --- | --- |
| Data first | 🟢 | 🔴 |
| Typed handoffs alongside the documents | 🟢 | 🟢 |
| Strictly structured Markdown | 🔴 | 🟢 |

🟢 meets · 🟠 partly, or at a cost · 🔴 fails · ⚪ not discussed

## Decision

Typed handoffs alongside the documents. A fact a later step or command acts on is typed, not parsed out of a document.

The same schema, exported as JSON Schema, is what the model's answer is held to on every harness that has a driver. ADR-0025 settles how: a session ends with one answer, its outcome for the orchestrator and its handoff for the next steps.

## Consequences

- A fact the factory takes from an agent's answer is checked against a schema, and the documents stay free to edit.
