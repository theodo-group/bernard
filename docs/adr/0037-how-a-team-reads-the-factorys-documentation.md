# How a team reads the factory's documentation

Accepted · 2026-10-30

## Context

A project's team could read the factory's documentation only on GitHub, where the repo is private, and never for the version its project pins.

## Criteria

1. **The pinned version, for the team**: the team reads the documentation of the version it pins, which GitHub never shows it.
2. **Plain markdown, one copy**: the pages stay the repo's markdown, written for GitHub, and a second copy would leave GitHub showing the stale one.
3. **Tooling the team knows**: the team already runs VitePress on project A.
4. **A core for every project**: a rule written for this repo stays out of the core.

## Options

- **Docusaurus, or Starlight on Astro.** Unlike VitePress, which builds plain markdown with no change to it (2), and which the team already runs on project A (3).
- **A VitePress site, shipped in the package and served by `bernard view`.** A team reads the documentation of the version it pins, offline (1). The pages stay the repo's markdown, written for GitHub (2), and the site is built as project A builds its own (3). This repo's overlay makes the documentation part of every change, and the core is unchanged (4). The package grows by about 5 MB unpacked.
- **The pages copied into `packages/docs/`.** Two copies of each guide, and GitHub would show the stale one (2).
- **A site hosted online only.** The repo's GitHub plan has no Pages for it, and an online site shows `main`, not the pinned version (1).
- **The directive in the core's `implement` skill, behind a new slot.** Every project would get a rule written for this repo (4).

## Comparison

| Option | 1. Pinned version | 2. Plain markdown | 3. Known tooling | 4. Core for every project |
| --- | --- | --- | --- | --- |
| Docusaurus, or Starlight | 🟢 | 🟠 | 🔴 | 🟢 |
| A VitePress site in the package | 🟢 | 🟢 | 🟢 | 🟢 |
| The pages copied | 🟢 | 🔴 | 🟢 | 🟢 |
| A site hosted online only | 🔴 | 🟢 | 🟢 | 🟢 |
| The directive in the core | 🟢 | 🟢 | 🟢 | 🔴 |

🟢 meets · 🟠 partly, or at a cost · 🔴 fails · ⚪ not discussed

## Decision

A VitePress site, shipped in the package and served by `bernard view`. This ADR holds two decisions: how a team reads the documentation, and that documentation is part of every change of this repo.

- The documentation becomes a website, built with VitePress, as project A builds its own. The pages stay the repo's markdown, written for GitHub: the site holds no copy of them.
- The package ships the site, and `bernard view` serves it next to the run viewer. A team reads the documentation of the version it pins, offline.
- A link to a missing file fails the build, which CI runs.
- This repo's overlay makes the documentation part of every change. The core is unchanged: another project keeps its documentation its own way.

Hosting the site online as well stays open.

## Consequences

- The package grows with the pages, their search index, the framework and its fonts.
- Every page ships in the public package, the ADRs and CONTRIBUTING with them.
- A link to a file that is not a page leads to GitHub, at the version's tag. A release's branch has no such tag yet.
