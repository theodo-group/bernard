# Telemetry

Telemetry is what a run shows whoever follows it: its trace and each session's log. By default, it goes to a folder on the machine, and you have nothing to set.

**I want to…**

- [watch a run in the browser](#watch-a-run-in-the-browser)
- [change the runs folder](#change-the-runs-folder)
- [keep the traces after a workspace is deleted](#keep-the-traces-on-a-branch)
- [send the spans to Grafana, Datadog or Honeycomb](../observability.md)

## Watch a run in the browser

```sh
bernard view   # http://localhost:4321; --port changes it
```

![The run viewer's page of a feature, with its pipeline and the state of each step.](../assets/screenshots/run.png)

<details>
<summary>How the viewer reads the runs</summary>

- It reads them back through the telemetry port, never from a run's files ([IDR](../idr/telemetry-and-viewer.md#the-port)).
- With the `branch` adapter, it first restores the archived runs into the runs folder, which the port then reads (fetch only, every 30 s).
- The factory's package ships the viewer, and the documentation site, which the viewer serves under `/docs/`.

</details>

## Change the runs folder

The `jsonl` adapter keeps each run in its own folder, as JSON lines. In `.factory/factory.config.ts`:

```ts
adapters: {
  telemetry: { type: 'jsonl', dir: 'tmp/factory/runs' },
},
```

| Field | Default | Meaning |
|---|---|---|
| `dir` | `runs/` in `paths.scratch` | The folder of the runs, from the project's root. |

> [!WARNING]
> An attempt's log can quote secrets: git-ignore the folder. The default one is, since `bernard init` ignores the scratch folder.

## Keep the traces on a branch

On Coder, a workspace is deleted once its feature is delivered, and its runs with it. The `branch` adapter writes the same folder, then archives each run's trace on a branch of your remote when the run ends:

```ts
adapters: {
  telemetry: { type: 'branch', branch: 'bernard/runs' },
},
```

**Check it worked:** once a run ends, the branch is on your remote: `git ls-remote origin bernard/runs`.

| Field | Default | Meaning |
|---|---|---|
| `branch` | `bernard/runs` | The branch that holds the archived runs, created with the first archive. |
| `dir` | `runs/` in `paths.scratch` | The folder of the live runs, as for `jsonl`. |

[Follow a run](../observability.md#read-a-run-after-its-workspace-is-gone) says what is archived, and when ([IDR](../idr/telemetry-and-viewer.md#the-archive)).

<details>
<summary>Which branch names are refused</summary>

The records' branch, a name git takes for no branch, and a pipeline's base branch, `feat`, `ticket` and any branch under one of them, as for the [records](records.md).

</details>
