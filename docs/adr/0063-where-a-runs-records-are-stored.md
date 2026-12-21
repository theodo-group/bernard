# Where a run's records are stored

Accepted · 2026-11-23

## Context

A record is committed on a code branch (ADR-0017). Under `per-feature`, a ticket's record is on the ticket's branch and lands with its code. Under `per-ticket`, the ticket's working copy writes it, and the runner carries it to the feature's working copy and commits it on the feature branch (ADR-0051). Its readers follow the branches: a resume reads the working copy and the ticket's and feature's branches, `bernard status` reads the remote's feature, ticket and base branches, and `bernard optimise digest` reads the base branches only, where a feature counts as merged once its record is there (ADR-0055).

Three problems follow:

1. A graph that ends on `report` (ADR-0056) leaves its record on a branch that is never merged. The digest never reads it, and it is lost once the branch is deleted.
2. A code review mixes the records with the code: ADR-0017 only folds `.pipeline/` in a pull request's diff.
3. Records live in `paths.features`, in the repo, on the code's branches. A project cannot keep them on a branch of their own, in another repo or in a database.

## Criteria

1. **No record is lost**: whatever a graph ends on, every record reaches one durable place that status, resume and optimise read.
2. **Code reviews hold code only**: no record in a ticket's or a feature's pull request.
3. **The store is the project's choice**: a branch, another repo or a database.
4. **Parallel writers never conflict**: tickets and features in parallel write records without blocking each other (ADR-0017).
5. **Resumes without a remote**: a run resumes on the machine that ran it (ADR-0020).

## Options

- **Today: on the code branches, in `paths.features`.** A record ending on a branch that is never merged never reaches the digest, and is lost with the branch (1). It sits in the pull requests next to the code (2), and its place is fixed (3). Each ticket writes its own branch, so parallel writers never meet (4), and a resume reads the local branches (5).
- **A records branch, hard-coded, in the same repo.** Every record is committed on one branch that no code reaches, whatever the graph ends on (1, 2). Its place is still fixed (3). Every run pushes to it, so a rejected push rebases and retries; each writer owns its folder, so the rebase never conflicts (4 🟠). A resume reads the local branch first (5).
- **A records port, `adapters.records`, shipped with one adapter: a records branch in the same repo.** Meets 1 and 2 as the option above. A project picks its store, and another repo or a database comes as an adapter once a project needs one (3, ADR-0013). The branch adapter retries its pushes as above (4 🟠), and only it resumes without a remote (5 🟠).
- **Outside git, in a database only.** ADR-0009 rejected one. Nothing is lost and no review sees a record (1, 2), and a database takes parallel writers (4), but every project needs one (3), and a run cannot resume without reaching it (5).

## Comparison

| Option | 1. No record lost | 2. Code-only reviews | 3. Store chosen | 4. Parallel writers | 5. Resumes offline |
| --- | --- | --- | --- | --- | --- |
| Today: on the code branches | 🔴 | 🔴 | 🔴 | 🟢 | 🟢 |
| A records branch, hard-coded | 🟢 | 🟢 | 🔴 | 🟠 | 🟢 |
| A records port, a branch adapter | 🟢 | 🟢 | 🟢 | 🟠 | 🟠 |
| A database only | 🟢 | 🟢 | 🔴 | 🟢 | 🔴 |

🟢 meets · 🟠 partly, or at a cost · 🔴 fails · ⚪ not discussed

## Decision

A records port, `adapters.records`, shipped with one adapter: a records branch in the same repo. It is the only option with no 🔴: no record is lost and no review sees one (1, 2), and a project picks its store (3), at the cost of retried pushes and of a resume that needs the store (4, 5).

- **The port.** Every record line, handoff and file a step adds for review is written through `adapters.records`, and every reader reads through it. A record keeps its layout, a `feature/` folder and one folder per ticket (ADR-0017).
- **The branch adapter**, the default, commits the records on a branch of their own, `bernard/records` unless the adapter names another. No pull request targets it and nothing merges it: it is factory data, not code. Each writer owns its folder, so a rejected push rebases and retries without a conflict. A resume reads the local branch first, then the remote's (ADR-0020).
- **The working copy.** Steps still read their handoffs from `handoffDir`. `.pipeline/` is git-excluded in every working copy, so no code branch carries a record, under `per-feature` as under `per-ticket`.
- **The readers.** A resume, `bernard status`, the `optimise` digest, the feature pull request's description (`ready-for-review`, ADR-0056), the tracker's duplicate check and `bernard run --fresh` read through the port.
- **The digest** analyses a feature once its record says it ended, no longer once its record reaches a base branch, so a feature that ends on `report` is analysed too.
- **What goes.** The record commits on code branches, the carrying of a `per-ticket` ticket's record to the feature's working copy (ADR-0051), and the `.gitattributes` folding of `.pipeline/`.

## Consequences

- Amends ADR-0017: a record is written through the records port, no longer committed on its ticket's branch. A record that cannot be written still stops the run.
- Amends ADR-0020: a resume reads the records through the port.
- Amends ADR-0051: under `per-ticket`, a ticket's record is not on the feature branch but in the records store, and the feature pull request holds the feature's upstream documents and reports.
- Amends ADR-0055: the digest reads ended features from the records store.
- ADR-0056's `report` loses no record: whatever the run pushed stays on the remote, and its records are in the store.
- The feature's upstream documents, such as its plan, stay on the feature branch: they are not records.
- Another repo or a database comes as an adapter once a project needs one (ADR-0013). The `mongodb` adapter now exists, beside `branch`: the decision is unchanged.
