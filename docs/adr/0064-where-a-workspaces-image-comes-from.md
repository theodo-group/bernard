# Where a workspace's image comes from, and which template version builds it

Accepted · 2026-11-23

## Context

The Coder runner creates each workspace from a template (ADR-0004). The reference template, `core/coder/template/`, holds `main.tf`, with the checkout script, the `PATH` and the git credential helper, and a `Dockerfile`, `node:24-trixie` with `tmux`. Its `docker_image.workspace` builds the template's folder and tags the image by the Dockerfile's hash.

A feature blocked twice on one ticket: Chromium could not start in its workspace, which lacks `libnspr4.so`, and the step runs as `node`, without root, so it could not install it. Two gaps:

1. **A project cannot add system dependencies to the image.** Libraries, browsers and CLIs need root at build time. The image is core's, and the only way out is to copy the whole reference template, `main.tf` with it, and push it by hand.
2. **A changed template never reaches Coder.** The setup check pushes the reference template only when the template is missing or lacks the runner's four parameters. A template that has them stays at its version, whatever core or the project changed since. And `coder start` keeps an existing workspace on the version it was built from: `coder list` marks it outdated, and its steps run on the old image.

## Criteria

1. **No silent copies**: core logic, such as the checkout script, stays in core, where a new version of the factory updates it (ADR-0010).
2. **A project adds what its checks need**: any system package, at build time, as root.
3. **What runs is what the overlay says**: a step runs on the image the overlay names today, not on the one a past run pushed.
4. **A shared Coder is not taken over**: a Coder that other people or projects use changes only when a human pushes to it.
5. **Explicit over implicit**: the run says what it pushes, promotes or updates, and why.

## Options

Where the image lives:

- **Today: core's Dockerfile only.** No copy (1), but no project can add a package (2).
- **The project supplies the whole template.** The overlay holds a copy of `main.tf` and its Dockerfile. Anything can be added (2), but the checkout script, the `PATH` and the credential helper are copied out of core, and drift from it silently (1).
- **The project supplies only the image.** A runner field, `dockerfile`, names a Dockerfile of the overlay. Bernard builds the folder it pushes from core's `main.tf` and that Dockerfile, or core's Dockerfile when the field is unset. The project adds any package as root (2), and core keeps its logic (1). It is a parameter the overlay sets, which ADR-0010 provides for.

Which template version a workspace is built from:

- **Today: push only when missing or mismatched.** Nothing is taken over (4), but a changed Dockerfile or `main.tf` never reaches Coder, and an existing workspace keeps its old version (3).
- **Push and promote on every Coder.** The template follows the overlay everywhere (3), but a shared Coder changes under its other users (4).
- **Promote, local Coder only.** Each pushed folder is a version named after its hash. With `local: true`, bernard owns that Coder: it pushes the folder, or promotes the version of that hash when one exists, and updates an outdated workspace before a step runs in it (3), saying so (5). On a shared Coder it pushes nothing and warns, printing the push command (4, 5); the workspaces there follow once a human pushes (3 🟠).

## Comparison

| Option | 1. No silent copies | 2. Packages added | 3. Runs what the overlay says | 4. Shared Coder kept | 5. Explicit |
| --- | --- | --- | --- | --- | --- |
| Core's Dockerfile only | 🟢 | 🔴 | ⚪ | ⚪ | ⚪ |
| The project's whole template | 🔴 | 🟢 | ⚪ | ⚪ | ⚪ |
| The project's image only | 🟢 | 🟢 | ⚪ | ⚪ | ⚪ |
| Push when missing or mismatched | ⚪ | ⚪ | 🔴 | 🟢 | 🟢 |
| Push and promote everywhere | ⚪ | ⚪ | 🟢 | 🔴 | 🟢 |
| Promote, local Coder only | ⚪ | ⚪ | 🟠 | 🟢 | 🟢 |

🟢 meets · 🟠 partly, or at a cost · 🔴 fails · ⚪ not discussed

## Decision

The project supplies only the image, and bernard promotes its version on the local Coder only. They are the only options with no 🔴: core keeps its logic while a project adds any package (1, 2), and the workspaces follow the overlay on the Coder bernard owns, without touching a shared one (3, 4).

- **The image.** The overlay may name a Dockerfile of its own, which replaces core's. The rest of the template stays core's.
- **The version.** Each pushed template is a version named after its content, so bernard knows whether the active one is the one the overlay makes.
- **A local Coder** takes that version without asking, and each outdated workspace is updated before a step runs in it, never while a step may still run there.
- **A shared Coder** is only warned about, with the command that pushes: the run goes on with the active version.
- A template that is missing, or does not fit the runner, is pushed only once a human allows it.

## Consequences

- A change to core's template or to the project's Dockerfile reaches the local Coder at the next run, and each of its workspaces before its next step.
- An update rebuilds the workspace from the new image, but keeps its working copy.
- A project that pushed its own template to a shared Coder gets the warning at each run.
- A project whose checks need a system package, such as a browser, adds it in its Dockerfile.
