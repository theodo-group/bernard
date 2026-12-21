# How the core uses external tools

Accepted, amended by ADR-0069 and ADR-0070 · 2026-10-05

## Context

The two existing factories already use different tools (Bitbucket vs GitHub, different Jira setups), and keeping Theodo-internal infrastructure in adapters is what keeps the core white-label.

## Criteria

1. **Different tools per project**: the two existing factories already use different tools (Bitbucket vs GitHub, different Jira setups).
2. **White-label core**: keeping Theodo-internal infrastructure in adapters is what keeps the core white-label.

## Options

- **External tools behind ports.** The core calls ports, and adapters implement them: Jira, GitHub, Bitbucket, Notion, Coder… (1). Keeping Theodo-internal infrastructure in adapters is what keeps the core white-label (2).

## Comparison

| Option | 1. Different tools | 2. White-label |
| --- | --- | --- |
| External tools behind ports | 🟢 | 🟢 |

🟢 meets · 🟠 partly, or at a cost · 🔴 fails · ⚪ not discussed

## Decision

External tools behind ports. The core never names an external tool. It calls ports (`tracker`, `forge`, `docs`, `runner`, `telemetry`, `legacy-tracer`), and adapters implement them: Jira, GitHub, GitLab, Azure DevOps, Notion, Coder, one tracer per legacy technology…

## Consequences

- The v1 adapters are the ones the existing factories need: Jira, Notion, Coder, and the forges.
- The `forge` port exists, with GitHub, GitLab and Azure DevOps as its adapters, each over the forge's own command-line tool (`gh`, `glab`, `az`): `bernard merge` and `bernard ready-for-review` open a pull request and read its checks through it (ADR-0036). Bitbucket waits for a project that needs it (ADR-0013).
- Telemetry is a port from v1. The default adapter writes local JSONL.
- The `tracker` port exists, with Jira Cloud as its first adapter: a feature starts from an issue, and the issues of the feature and its tickets follow the run.
- The `runner` port also reads and restores the working copy where a step ran, so write scopes are checked in the same environment (ADR-0014).
- No secrets live in the core or in an overlay. Adapters read them from the environment or from the harness's secret store.
