# Plan: an `Attempt` object holds the context of an attempt while it runs (#108)

No ADR: an implementation detail, as the ticket says. If a rule is worth stating, it goes in `docs/idr/steps-and-endings.md` (see Docs).

## Today

- `packages/cli/src/runners/agent-step.ts` (`runAgent`) and `command-step.ts` (`runCommand`) keep `began`, `reported`, `reportedModel`, `code`, `measuredUsage` in locals, each with its own `crash` closure; both pass `work`, `request`, `running` to the helpers of `step-run.ts` (`begin`, `followAttempt`, `readMachineUsage`, `dropFolder`, `writeHandoff`, `startOf`, `interruption`).
- `runStep` in `runners/git/steps.ts` builds the `Running` (where, attemptId, signal, `SupervisedAttempt`, rejoin) and `dispatch`es on `isCommandRequest`.
- The attempt number is computed in several places, with no single rule:
  - `orchestrator/src/step/history.ts`: `attemptsOf(...).length` (+1 in `withAttempt`, `withCrash`; plain in `failuresOf`, `retryFailureOf`);
  - `step/request.ts:63` and `lane-implementations.ts:128,142`: `attemptsOf(...).length (+ 1)`;
  - `orchestrator/src/status.ts:128`: `context.history.filter((done) => done.step === step).length + 1`, which ignores the ticket (the filter of `attemptsOf` does not);
  - `stopped-feature.ts:74`: `request.attempt - 1`.

## Part 1: the number (commit 1)

In `packages/orchestrator/src/step/history.ts`:

- `nextAttempt(context, step): number`: the number of the attempt about to run, `attempts of the step for the context's ticket + 1`.
- `currentAttempt(context, step): number`: the number of the latest attempt recorded, the count itself (0 when none).
- `attemptsOf` becomes private to the file (the filter stays in one place). Today's callers use it for the count only; `rg attemptsOf` confirms before removing the export. The mongodb `attemptsOf` in `cli/src/adapters/mongodb/records.ts` is an unrelated local function and is left alone.
- Callers switch: `withAttempt`/`withCrash` (`nextAttempt`), `failuresOf` and `retryFailureOf` (`currentAttempt`), `step/request.ts` (`nextAttempt`), `lane-implementations.ts` (`nextAttempt` at :128, `currentAttempt` at :142), `status.ts` (`nextAttempt`).
- `stopped-feature.ts`: the parked attempt's request is built from `ticketRequest`, which carries the next number; replace `request.attempt - 1` with `currentAttempt(snapshot.context, step)`.

Decision: `status.ts` adopts the ticket-aware rule. The old filter ignored `ticket`, which only differed for a step id run by both the feature and a ticket; the viewer then showed a number the orchestrator did not use. This is a bug fix of the displayed number, covered by a new test in `orchestrator` (a step recorded by two tickets). The prototype of the ticket touched 5 files with no test to change; the one added test covers `nextAttempt`/`currentAttempt` and that status case.

## Part 2: `Attempt` (commit 2)

New `packages/cli/src/runners/attempt.ts`, built from `step-run.ts`, whose helpers move into the class and disappear from it (`stoppedOnFailure` stays there: it is about a rejoin, not an attempt).

```ts
abstract class Attempt {
  constructor(work: GitWork, { request, where, attemptId, signal, supervised: SupervisedAttempt, rejoin })
  readonly began = Date.now()
  reported?: HarnessUsage; reportedModel?: string; exitCode?: number; measured?: MachineUsage
  // shared
  begin(): Promise<void>          // emits step.start (via abstract startEvent()), starts the process unless rejoin/aborted, crashes on failure
  follow(options): Promise<{stream, followed}>   // followAttempt, with the abstract onLine
  measure(): Promise<MachineUsage> // readMachineUsage, cached in `measured`
  writeHandoff(handoff)
  crash(message): Promise<never>  // measure, session(), dropFolder, emit step.end with error, throw ReportedCrash
  end(outcome, handoff): StepRun  // session(), emit step.end, return { outcome, session }
  // differs
  abstract launch(): input of the process        // what they launch
  abstract read(line: string): void              // how they read a line
  abstract outcome(followed, stream): Promise<…> // how they read the outcome
  abstract session(): Promise<Session>
  abstract run(): Promise<StepRun>               // template: begin, follow, check end/exit, outcome, handoff, end
}
```

- `run()` is the one shared sequence: `begin`, `follow`, an interrupted or exit-less end crashes (messages unchanged), `outcome()` (a crash message or an outcome and handoff, plus the warning for a command), `writeHandoff` (its failure keeps both messages: `writing the handoff failed: …`; the agent's variant ends with a `step.end` error and a `ReportedCrash` without dropping the folder, the command's goes through `crash`; this difference is kept by an overridable `handoffFailed(message)` so no trace event changes).
- The class lives only in the runner's memory. History, records and snapshots keep `StepAttempt` and the record lines. A replayed attempt has no `Attempt`. A rejoin creates a new one from its step folder (`rejoin: true`, so `begin` skips the start).
- It does not choose its number: `request.attempt` comes from the orchestrator.

## Part 3: `CommandAttempt` then `AgentAttempt` (commits 3 and 4)

- `CommandAttempt` (`runners/command-attempt.ts`, absorbing `command-step.ts`: `commandScript`, `COMMAND_GRACE`): `launch()` is `{ exports: {}, command, merged: true }`; `read` appends each line to `attempt-output` and `attempt-log`; `outcome` reads `result.json` with the measure in one script, calls `commandOutcome`, emits the `warning`; its session is `{ usage: { durationMs, ...measured } }` with `exitCode` on `step.end`.
- `AgentAttempt` (`runners/agent-attempt.ts`, absorbing `agent-step.ts`): `launch()` uses `driver.environment/command/files`; `read` appends output/log and keeps `reported`/`reportedModel`; `outcome` is `driver.answer`; its session carries `model`, `tier`, `effort`.
- Commit order follows the ticket: the base class first with `CommandAttempt` as its first subclass (the simpler one, which proves the template), then `AgentAttempt`; `runAgent`/`runCommand` and their `crash` closures are deleted as each lands, and `runner.ts` / `steps.ts` keep compiling at each commit.
- `gitSteps` (`runners/git/steps.ts`): `dispatch` becomes `attemptFor(request, running)` returning `new CommandAttempt(...)` or `new AgentAttempt(...)`; `runStep` and `rejoinStep` call `.run()`. `Running` and the `supervised` pair collapse into the constructor argument.

## Part 4: the names (commit 5)

`SupervisedAttempt` (the process), `StepAttempt` (a line of the history) and the viewer's `Attempt` already exist, so the new class collides with the viewer's only by name, in another package. Decision: keep `Attempt` for the runner's class (the ticket's name, and `CONTEXT.md`'s **Attempt** is the run itself), keep `SupervisedAttempt` and `StepAttempt`, and do not rename the viewer's. The doc comment-free rule applies: no new comments except warnings. Record the three meanings in the glossary entry **Attempt** (`docs/glossary/pipeline.md`) in one sentence each if the entry does not already separate them.

## Docs

- `docs/glossary/pipeline.md` **Attempt**: add that the runner holds it as an object while it runs and that its number is the next one of the history, chosen by the orchestrator.
- `docs/idr/steps-and-endings.md`: one rule: the number of an attempt is `nextAttempt`/`currentAttempt` of `step/history.ts` only; the runner never computes it.
- No `demo/` change: an internal refactor that shows nothing new (CLAUDE.md's demo rule is for features added to the factory); the demo's existing replay exercises both runners.

## Acceptance criteria and how each is checked

| Criterion | Check |
|---|---|
| `gitSteps` creates an `AgentAttempt` or `CommandAttempt`; `runAgent`, `runCommand` and both `crash` closures are gone | `rg "runAgent\|runCommand" packages` is empty; the typecheck |
| Next and current number each computed in one function of `step/history.ts`, used by `status.ts`, `stopped-feature.ts`, `step/request.ts`, `lane-implementations.ts` | `rg "attemptsOf\|\.attempt - 1\|history\.filter" packages/orchestrator/src` shows only `history.ts`; new unit tests for both functions, incl. two tickets sharing a step id |
| Trace events, records, handoffs, messages unchanged | the runners' existing tests (`runner.test.ts`, `step-run.test.ts`, `tickets-handoff.test.ts`, `left-on-fatal.test.ts`) pass without edit; the crash, handoff-failure and interruption messages are moved verbatim |
| Existing tests pass under both supervisors and on a rejoin | the same suites, which already run `none` and `tmux` and rejoin; plus `pnpm` checks of `CONTRIBUTING.md` (typecheck, lint, tests) after each commit |
| The class lives in memory only; replay has no `Attempt`; rejoin builds one from its step folder | `Attempt` is not exported from any package contract, nothing in `packages/contracts` or records imports it; the rejoin test of `runner.test.ts` |
| It does not choose its number | its constructor takes `request.attempt`; no call to `nextAttempt` in `packages/cli` (`rg`) |
