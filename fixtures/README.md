# Fixtures

Reference projects. Each one has a `.factory/` overlay and commits the files `bernard sync` generates from it.

- `claude-code/`, `pi/` and `copilot/`: one per harness, for the render tests.
- `starters/<forge>/`: the minimal overlay `bernard init --forge <forge>` writes into a project, following [docs/getting-started.md](../docs/getting-started.md): `github/` and `azure-devops/` (ADR-0027).
- `viewer-run/`: two trimmed recorded runs of one feature, `expense-reports`, in the layout of `jsonlTelemetry` (ADR-0004): their identity (`run.json`), trace, machines, snapshots and a few session logs. `20261103-141000` opens the feature's `research` and stalls at the next step; `20261104-091500` resumes it (`command: "resume"`) and carries on to the last ticket's review. The viewer's server links them (`resumes`, `resumedBy`), and the screenshot server pins the earlier run's last activity before the later one's. `pnpm docs:screenshots` serves the viewer on it to take the screenshots of `docs/assets/screenshots/`, with no session and no token. `viewer-run/project/project.json` is the records store of the project page: a `Project` payload with four features (one ended on `report`, one blocked, one in progress with no cost yet, one done and priced in AI credits) and a config with no `tracker` and a pipeline with no upstream, which the screenshot server answers `GET /api/project` from, filtering its features with the CLI's own `keptBy` and totalling the ones it keeps. It is not a project: `bernard sync` does not touch it.

CI runs `pnpm check:sync`, which also checks this repo's own `.claude/` (ADR-0016). Any change to a core prompt or to a renderer therefore shows up here as a diff to review: run `pnpm sync:all` and commit the result with the change.
