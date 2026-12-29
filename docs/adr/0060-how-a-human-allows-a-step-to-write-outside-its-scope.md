# How a human allows a step to write outside its scope

Accepted · 2026-11-19

## Context

A step that changes a file outside its write scope fails with the class `out-of-scope-write`, and the orchestrator restores the file to the commit the step started from (ADR-0014). The work is lost, and the scope is the overlay's: a step that must write `.github/workflows/x.yml` once cannot, unless the project edits `.factory/`, which the recorded pipeline does not read after the run started (ADR-0020), so the human restarts the feature. The team asks for a way to let a step write those paths and carry on.

## Criteria

1. **The human decides, once, for one ticket**: the allowance covers the ticket that needs it, and no other.
2. **The work is kept**: the changes the step made are not made again by the next attempt.
3. **A replay gives the same run**: the allowance is a line of the record, and the recorded pipeline stays what the run started with (ADR-0020).
4. **The scope keeps its meaning**: a step with no human allowance still fails and is restored, and the viewer offers only what a step actually wrote.
5. **Simple to operate**: one command or one button, no edit of the overlay.

## Options

- **Edit the overlay's scope and restart the feature.** The scope changes for every ticket and every later run (1 🔴), and the recorded pipeline is not read after the start, so the run starts again and the work is made again (2 🔴, 3 🟠, 5 🔴).
- **A human event `allow`, with a patch of the restored changes.** The event carries the paths and who allowed them, and is replayed like `retry`: the machine adds the paths to the ticket's context as extra globs and runs the step again (1, 3, 5). The orchestrator saves the patch of what it restores in the attempt's folder, and `resume --allow` puts the allowed files back (2). The viewer offers the restored paths only (4).
- **Do not restore the changes of a step.** The scope would no longer stop an agent from reaching a green result by changing what proves it (4 🔴, ADR-0014).
- **Edit the step's request by hand and retry.** Nothing records it, so a replay gives another run (3 🔴), and the working copy holds files no line explains.

## Comparison

| Option | 1. One ticket | 2. Work kept | 3. Same replay | 4. Scope's meaning | 5. Simple |
| --- | --- | --- | --- | --- | --- |
| Edit the overlay, restart | 🔴 | 🔴 | 🟠 | 🟢 | 🔴 |
| `allow` event and a patch | 🟢 | 🟢 | 🟢 | 🟢 | 🟢 |
| Do not restore | 🟢 | 🟢 | ⚪ | 🔴 | 🟢 |
| Edit the request by hand | 🟠 | 🟠 | 🔴 | 🟠 | 🟠 |

🟢 meets · 🟠 partly, or at a cost · 🔴 fails · ⚪ not discussed

## Decision

A human event `allow`, with a patch of the restored changes.

- **The event carries the paths and who allowed them.** It is taken wherever the ticket takes `retry`, and runs the step again as `retry` does.
- **It holds for the ticket's steps that are checked, and no other ticket's.** The pipeline recorded at the start is untouched, and the config is not read.
- **What the orchestrator restores is kept as a patch** in the attempt's record. The allowed files are put back from it, and a patch that no longer applies stops the resume before anything is recorded.
- **The viewer offers the restored paths only**, and its server refuses any other.

This amends ADR-0014, where the work outside the scope was lost, and ADR-0020.

## Consequences

- The CLI may allow any path, and the viewer only what a step wrote and the orchestrator restored.
- A binary file is not in the patch: the step has to make it again.
- A feature's own steps take no allowance.
