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

Typed handoffs alongside the documents. A fact the machine acts on lives only in the handoff. When a human edits a document at a gate, the handoff is re-extracted and validated again.

The same schema, exported as JSON Schema, constrains the model's output on both harnesses. ADR-0025 settles how: a session ends with one answer, its outcome for the orchestrator and its handoff for the next steps.
