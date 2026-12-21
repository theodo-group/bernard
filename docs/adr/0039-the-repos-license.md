# The repo's license

Superseded by ADR-0033 · 2026-10-23

## Context

The repo goes open-source, and it had no license: `package.json` said `UNLICENSED`, so nobody outside Theodo could use, copy or change the factory. The factory's content also ends up in other people's repositories: a project commits the package's tarball (ADR-0023), the files `bernard sync` renders from the core, and the core skills its overlay overrides (ADR-0010). The license must not stop a project, or its client's legal team, from adopting it.

## Criteria

1. **Free to adopt**: the license must not stop a project, or its client's legal team, from adopting it.
2. **No duty on changed files**: a project that overrides a core skill commits it in its client's repository, so a duty to mark it as changed, or copyleft obligations, would follow it there.
3. **One license for everything**: `core/` is what the package renders into each project, and a project should not have to tell which of its rendered files falls under which license.
4. **Easy to contribute**: outside contributions are rare, and a CLA would have every contributor sign one before a first pull request, a DCO a sign-off on every commit.

## Options

- **Apache-2.0.** It adds an explicit patent grant. Whoever redistributes a modified file must mark it as changed (2). A project that overrides a core skill and commits it in its client's repository would have to, for a grant that matters little to skills and a CLI.
- **The MIT license, with no CLA and no DCO.** Anyone may use, change, redistribute and sell the factory, as long as they keep the notice (1). What a project writes in its overlay is its own: the license only asks that the notice stays with what it copies from the factory (2). One license covers the whole repo, `core/` included (3), and a contribution comes in under the license the repo goes out under (4).
- **A copyleft license, MPL-2.0 or AGPL-3.0.** Core files a project changes, or the whole factory under AGPL-3.0, would carry obligations into client repositories (2), and a client's legal team would have to clear them before a project could adopt the factory (1).
- **A separate license for the docs and `core/`, such as CC-BY-4.0.** One package would ship under two licenses, and a project would have to tell which of its rendered files falls under which (3).
- **A CLA.** It would let Theodo Group relicense the contributions. We don't plan to, and every contributor would have to sign one before a first pull request (4).
- **A DCO, with a `Signed-off-by` line on every commit.** It records that each contributor has the right to submit their change. A check and a sign-off on every commit, while outside contributions are rare (4).

## Comparison

| Option | 1. Free to adopt | 2. No duty | 3. One license | 4. Easy to contribute |
| --- | --- | --- | --- | --- |
| Apache-2.0 | ⚪ | 🔴 | 🟢 | 🟢 |
| MIT | 🟢 | 🟢 | 🟢 | 🟢 |
| MPL-2.0 or AGPL-3.0 | 🔴 | 🔴 | 🟢 | 🟢 |
| A separate license for the docs and `core/` | ⚪ | ⚪ | 🔴 | 🟢 |
| A CLA | 🟢 | 🟢 | 🟢 | 🔴 |
| A DCO | 🟢 | 🟢 | 🟢 | 🟠 |

🟢 meets · 🟠 partly, or at a cost · 🔴 fails · ⚪ not discussed

## Decision

The MIT license, with no CLA and no DCO. So everything in this repo is under it:

- One license for the whole repo: the code in `packages/`, the skills, agents and fragments in `core/`, the docs and their images, the fixtures and the demo. `core/` is not documentation: it is what the package renders into each project, so it travels under the same terms as the code that renders it.
- The `LICENSE` file at the root holds the MIT text. `pnpm pack` adds it to the package's tarball, so the notice comes with the factory into every project that installs it.
- The copyright holder is Theodo Group, which owns the repo.
- No CLA and no DCO. A contribution comes in under the license the repo goes out under, as GitHub's terms of service provide, and its author keeps its copyright. CONTRIBUTING.md says so.
- The `license` field of every `package.json` says `MIT`, those of the private workspace packages and of the demo included.

We revisit the DCO if outside contributions grow.

## Consequences

- Anyone may use, change, redistribute and sell the factory, as long as they keep the notice.
- What a project writes in its overlay is its own: the license only asks that the notice stays with what it copies from the factory.
- The rendered files carry no notice of their own: the package that renders them carries it.
