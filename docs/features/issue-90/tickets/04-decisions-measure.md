# Measure: decisions per step and how often the choice is kept

Graph: `ticket`
Depends on: 01-decisions-contract-and-kept-path

## Goal

The records give, per step, the number of decisions and the share whose choice a human kept.

## Scope

- `packages/telemetry/src/runs/` (a `decisions` aggregate per step: count, kept share = `confirmed` over every decision a human settled), `src/spans/` if the attempt spans carry the count, their tests and fixtures (`packages/telemetry/test/fixtures/*.jsonl` keep `openQuestions` lines).
- The digest and `optimise` readers that expose step aggregates: `packages/cli/src/digest.ts` and the core `optimise` inputs that list them.

## Acceptance criteria

1. For a step with 4 decisions, 3 confirmed and 1 changed, the aggregate reports 4 and a kept share of 0.75 (`step-baselines.test.ts`).
2. Decisions taken alone under `decide-and-log` count in the total and not in the kept share.
3. A record with `openQuestions` counts as zero decisions and does not throw (telemetry fixtures).
4. The digest shows the aggregate (`pnpm test:int packages/cli/test/digest.int.test.ts`).
5. Existing behaviour kept: the other step baselines (duration, attempts, cost) are unchanged on the existing fixtures.

## Leaves out

The record fields themselves (01), the viewer (03), `docs/observability.md` (05).
