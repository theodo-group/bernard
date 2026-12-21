# Expense demo

A JSON API in TypeScript on Node 24 and Postgres.

## Commands

- `pnpm check`: type-check, then every test against the database in `DATABASE_URL`. It must be green before any change is done.
- `pnpm start`: migrates the database and serves the API on `PORT` (3000).

## Context

- The API is internal. The company's API gateway authenticates every caller and checks they may act on the employee in the path before a request reaches this service: routes do no authentication or authorization of their own.

## Layout and conventions

- One module per domain under `src/<domain>/`: `repository.ts` for SQL, `routes.ts` for HTTP, pure rules in their own file. `src/employees/` is the reference.
- Routes are registered in `src/server.ts`. `src/http.ts` holds the router and the response helpers (`json`, `badRequest`, `notFound`).
- Errors answer `{ "error": "<message>" }`: 400 for invalid input, 404 for an unknown resource.
- SQL is parameterized, always. Schema changes are new files in `db/migrations/`, numbered, never edits of an applied one.
- Money is integer cents in code and in the database.
- Node runs the TypeScript directly: relative imports end in `.ts`, and only erasable syntax is allowed (no enums, no namespaces, no parameter properties).
- Tests use `node:test` and `node:assert/strict`, one file per module in `test/`, through `test/support.ts` (a fresh migrated database per file, the API on a free port). Test files run one at a time.
- No new dependency.

## What not to touch

- `docs/features/`: the validated plan of each feature. Only the factory's `tickets` step writes tickets there.
