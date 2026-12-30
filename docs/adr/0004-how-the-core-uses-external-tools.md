# How the core uses external tools

Accepted · 2026-10-05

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

External tools behind ports: a project's tools differ, and the core stays white-label. A capability asks a port for what it needs from a tool that differs from one project to another, and an adapter per tool implements it. The project picks its adapters.

## Consequences

- A tool is added as a new adapter, when a project needs it.
- Telemetry is a port from v1, with a default that keeps it on the machine.
- No secrets live in the core or in an overlay: adapters read them from the environment or from the tool's own sign-in.
