# A crash is an attempt of its own

Accepted · 2026-11-18

## Context

ADR-0012 and ADR-0025 decided that a crash is retried and never logged as an attempt. The rerun of a crashed step then had the number of the attempt that crashed, and so its handoff directory: the rerun overwrote what the crashed attempt had written, and the progress and the trace showed two runs under one number.

## Criteria

1. **A crash stays visible**: each crash is told in the progress and the trace, with the request that crashed.
2. **No overwritten handoff**: each run of a step has a handoff directory of its own.
3. **Failures and crashes stay apart**: a crash never spends the `maxFailures` budget (ADR-0012).

## Options

- **Keep the crash out of the history.** The rerun reuses the number and the directory (1, 2).
- **Number the rerun apart from the history.** A second counter next to the attempts: two numberings to keep in step on replay (2).
- **Count the crash as an attempt, result `crashed`.** The rerun is the next number; failures are counted from the results, so the budget is untouched. Meets 1 to 3.

## Decision

A crash is an attempt of its own: the history holds it with the result `crashed`, and the rerun is `#n+1`, with its own handoff directory. It counts toward `maxCrashes` and never toward `maxFailures`. A block of a step failed by its crashes parks it without counting another attempt. A crash a record replays is not told again.

## Consequences

- ADR-0012's "It is not logged as an attempt", ADR-0025's and ADR-0026's "never logged as an attempt" no longer hold.
- A step that crashed once and then passed has two attempts.
