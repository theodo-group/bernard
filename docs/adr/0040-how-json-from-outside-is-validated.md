# How JSON from outside the process is validated

Accepted · 2026-11-12

## Context

The factory reads JSON it did not just build: run records on disk, handoffs and answers a session returns, the output of harnesses and forges. The config and the handoffs are parsed with Zod schemas; the run records are `JSON.parse`d with no schema, so the identifiers they hold are typed but never checked. A ticket brands the identifiers with Zod's `.brand()` and makes a raw string an identifier only by parsing it at a boundary. That rule needs one way to validate any JSON at those boundaries, records included, and it decides the library every contract is written in.

## Criteria

1. **Branded output**: parsing returns the branded identifiers of `ids.ts`, with no cast.
2. **JSON Schema export**: a handoff's schema goes to Claude Code's `--json-schema`, in draft 7 (ADR-0025).
3. **Errors to act on**: a bad record or handoff names the field and what is wrong, for a human or for the session told to fix it.
4. **One library**: the config, the handoffs and the records are written in one, with no second dependency to learn and ship.

## Options

- **Zod schemas, parsed at each boundary.** The current way for the config and the handoffs; records gain a schema too. `.brand()` makes parsing return branded identifiers (1), `z.toJSONSchema` targets draft 7 (2), issues carry a path and a message (3), and it is already the one library (4).
- **Zod type guards.** The same schemas, used through `(x: unknown): x is T => schema.safeParse(x).success`. The guard narrows the input it was given, not the parsed output, so defaults and transforms are lost and the brand rests on the narrowing (1). Same export (2) and library (4), but the guard returns a boolean and drops the issues (3).
- **Valibot.** Modular schemas with `v.brand` (1). JSON Schema comes from a separate package, `@valibot/to-json-schema` (2). Issues carry a path (3). It replaces Zod everywhere or runs beside it (4).
- **ArkType.** Type-syntax schemas with `.brand()` (1) and `toJsonSchema` (2), and readable errors (3). It replaces Zod everywhere or runs beside it (4).
- **TypeBox and Ajv.** JSON Schema is the source (2). Ajv validates and narrows to the static type, with no brands (1); its errors are JSON pointers and keywords (3). Two libraries beside, or instead of, Zod (4).
- **typia.** Validators generated from TypeScript types by a compiler transformer, which tsdown and Vitest would need. Brands go through type tags, not nominal brands (1). It generates JSON Schema (2) and detailed errors (3), but is a second toolchain (4).

## Comparison

| Option | 1. Branded output | 2. JSON Schema | 3. Errors | 4. One library |
| --- | --- | --- | --- | --- |
| Zod schemas, parsed | 🟢 | 🟢 | 🟢 | 🟢 |
| Zod type guards | 🟠 | 🟢 | 🔴 | 🟢 |
| Valibot | 🟢 | 🟠 | 🟢 | 🔴 |
| ArkType | 🟢 | 🟢 | 🟢 | 🔴 |
| TypeBox and Ajv | 🔴 | 🟢 | 🟠 | 🔴 |
| typia | 🟠 | 🟢 | 🟢 | 🔴 |

🟢 meets · 🟠 partly, or at a cost · 🔴 fails · ⚪ not discussed

## Decision

Zod schemas, parsed at each boundary: the only option that meets all four criteria, and the one the contracts already use. A type guard is not a boundary: it keeps the unparsed value and throws the errors away. Every JSON the factory reads from outside goes through a Zod schema with `.parse`, or `.safeParse` where a failure is reported rather than thrown, and the run records gain theirs. The schemas of the run's own data live in `@bernard/contracts`; those of one outside tool's output live in its adapter or harness (ADR-0038), and all go through `parseJson`, which names the source and the field.

## Consequences

- A record that does not parse is an error naming its file and field, not a value typed by trust.
- No `x is T` guard built on `safeParse`: code that needs the value parses it.
- Changing a record's shape means changing its schema, in `@bernard/contracts`.
