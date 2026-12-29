# What Bernard ships as open source

Accepted · 2026-12-02

## Context

Clients fear being tied to Theodo, and to a private repo, once Bernard runs across their ecosystem. Theodo leans towards publishing Bernard under Apache 2.0 as an orchestrator with no Theodo expertise in it. The AI-mod knowledge moves to `theodo-group/future-of-software`, a private repo.

ADR-0001 makes the core the practice's migration factory: its default upstream, the `validate` handoff, the glossary and the demo all assume a legacy (ADR-0004, ADR-0007).

ADR-0033 puts the repo under PolyForm Shield 1.0.0, which is not an open-source license, and the npm package `@theodo/bernard` is published under it up to 0.1.3.

Publishing cannot be taken back. Beyond the tree, the 870 commits of `main`, their authors' emails, the data branches (`bernard/records`, `metrics`, `assets/pr-*`), the issues and the pull requests would go public. Client names appear in the business review deck, in the history and in commit authors' addresses.

## Criteria

1. **No client data leaks**: no client name, client record, internal address or secret goes public, since nothing can be taken back.
2. **No dependency on Theodo maintainers**: a client can run, fork and keep the factory without Theodo or a private repo. Theodo's migration expertise is a service, not part of the factory.
3. **Little work**: no mechanism the core lacks today, and little work before the repo opens.
4. **Project decisions kept**: `git blame` and the ADRs' links to commits and pull requests explain the code.

## Options

- **The core as the migration factory, this repo published as is (ADR-0001, today).** Every commit, author, issue, pull request and data branch goes public, and the client names in them cannot be removed (fails 1). Theodo's migration expertise ships in the open core (fails 2). Only the license changes (3), and every file keeps its history (4).
- **A generic core in a fresh public repo, the migration knowledge in `future-of-software`.** The tree, cleaned of migration and client names, becomes the first commit of a new public repo, and this repo stays private as the archive (1). A migration project gets the knowledge back through its overlay: upstream steps, skills, slots and overrides, as ADR-0010 provides and ADR-0001 foresaw (2). Slots and overrides exist (3). The public history starts at one commit, and only the archive keeps the rest (4).
- **A generic core in a fresh public repo, this repo as a migration pack.** The same fresh public repo (1, 2). This repo stays private and shrinks to a migration pack that Bernard imports, a mechanism the core lacks (fails 3). The pack keeps its history here, and the core's public history starts at one commit (4).

## Comparison

| Option | 1. No leak | 2. No dependency | 3. Little work | 4. Decisions kept |
| --- | --- | --- | --- | --- |
| The core as the migration factory, published as is | 🔴 | 🔴 | 🟢 | 🟢 |
| A generic core in a fresh repo, migration in `future-of-software` | 🟢 | 🟢 | 🟢 | 🟠 |
| A generic core in a fresh repo, this repo as a migration pack | 🟢 | 🟢 | 🔴 | 🟠 |

🟢 meets · 🟠 partly, or at a cost · 🔴 fails · ⚪ not discussed

## Decision

A generic core in a fresh public repo, the migration knowledge in `future-of-software`: with the migration pack, it is the only option that meets criteria 1 and 2, and unlike it, it needs no mechanism the core lacks.

This ADR holds three decisions:

- The core is generic: the migration knowledge leaves it for `future-of-software`.
- Bernard ships under Apache 2.0.
- It opens in a fresh public repo. This repo is renamed `bernard-archive` and stays private, with the history, issues and pull requests the public repo loses.

This supersedes ADR-0001, and ADR-0033 for the license, and amends ADR-0004 and ADR-0007.

## Consequences

- A client forks and runs Bernard without Theodo. A migration project takes what it needs from `future-of-software` through its overlay.
- The core ships no planning step: a project brings its own.
- The public `git blame` starts at one commit. The reasons behind the code live in the ADRs, which carry over without references to this repo's issues and pull requests.
- ADR-0039 rejected Apache 2.0 because a project that overrides a core skill must mark the file as changed. A project changes no file of the core: what it changes is in its own overlay (ADR-0079).
- What is set up on a repo, such as trusted publishing (ADR-0035), secrets, branch protection and GitHub Apps, is set up again for the new one.
