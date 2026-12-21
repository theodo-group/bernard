# The repo's license

Superseded by ADR-0070 · 2026-10-29

## Context

This supersedes the MIT license of ADR-0039. Under MIT, anyone could take the factory and sell it against us: a competing consultancy could sell migrations run with Bernard. We want our clients to keep using and changing the factory freely, without handing it to our competitors, and to choose ourselves when, if ever, it goes fully open.

## Criteria

1. **No resale by competitors**: under MIT, a competing consultancy could sell migrations run with Bernard.
2. **Free for our clients**: we want our clients to keep using and changing the factory freely.
3. **We choose when it opens**: we want to choose ourselves when, if ever, it goes fully open.
4. **Legal clearance**: a client's legal team clears a standard text faster than one we write.

## Options

- **Keep MIT.** It lets a competitor sell the factory, or services built on it, against us (1).
- **The PolyForm Shield License 1.0.0.** A standard text (4): anyone may use, change and redistribute the factory, as long as they don't compete with Theodo Group with it (1, 2), and Theodo Group, which holds the copyright, can release it under an open-source license later (3).
- **The Functional Source License (FSL).** It allows any use but a competing one, and turns into MIT two years after each release. It explicitly allows professional services, so a competing consultancy could sell migrations with Bernard (1); and its change to MIT is automatic, where we want to open the factory when we are ready (3).
- **A copyleft license, such as AGPL-3.0.** For the reasons of ADR-0039: obligations in client repositories (2), and it does not stop a competitor (1).
- **A custom license.** A client's legal team clears a standard text faster than one we write (4).

## Comparison

| Option | 1. No resale | 2. Free for clients | 3. We choose | 4. Legal clearance |
| --- | --- | --- | --- | --- |
| Keep MIT | 🔴 | 🟢 | ⚪ | 🟢 |
| PolyForm Shield 1.0.0 | 🟢 | 🟢 | 🟢 | 🟢 |
| FSL | 🔴 | 🟢 | 🔴 | 🟢 |
| AGPL-3.0 | 🔴 | 🔴 | ⚪ | 🟠 |
| A custom license | 🟢 | 🟢 | 🟢 | 🔴 |

🟢 meets · 🟠 partly, or at a cost · 🔴 fails · ⚪ not discussed

## Decision

The PolyForm Shield License 1.0.0. So everything in this repo is under it:

- One license for the whole repo, as ADR-0039 settled: the code in `packages/`, `core/`, the docs, the fixtures and the demo.
- The `LICENSE` file at the root holds the license's standard text, unchanged, followed by its required notice, `Copyright (c) 2026 Theodo Group`. `pnpm pack` adds it to the package's tarball, so the terms come with the factory into every project that installs it.
- The `license` field of every `package.json` says `PolyForm-Shield-1.0.0`, its SPDX identifier.
- Still no CLA and no DCO: a contribution comes in under the license the repo goes out under, and its author keeps its copyright.

## Consequences

- Our clients, and anyone else, may use, change and redistribute the factory, as long as they don't compete with Theodo Group with it, and pass on the license's terms and its required notice.
- Using the factory to provide a product or a service that competes with ours, migrations sold by another consultancy included, is not allowed.
- The factory is source-available, not open-source in the OSI's sense. Theodo Group, which holds the copyright, can release it under an open-source license later.
- What a project writes in its overlay stays its own. The rendered files carry no notice of their own: the package that renders them carries the license.
