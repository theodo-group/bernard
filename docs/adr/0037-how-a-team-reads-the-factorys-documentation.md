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

A VitePress site, shipped in the package and served by `bernard view`. The documentation becomes a website, built with VitePress, as project A builds its own:

- `packages/docs` holds the site's configuration and theme, not the pages: the pages stay the repo's markdown, written for GitHub. A link to a page stays on the site; a link to any other file opens it on GitHub at the version's tag; a link to nothing fails the build.
- `SECTIONS` in `packages/docs/.vitepress/config.ts` is the sidebar, the nav and the pages; the ADRs come from their folder. `NOT_PAGES` names the markdown that is never a page: the build fails on a markdown file in neither.
- The pages never use Vue: a `{{` stays text.
- `pnpm build` builds the site into `dist/docs/` and the package ships it. `bernard view` serves it under `/docs/`, each linking to the other. A team reads the documentation of the version it pins, offline.
- `pnpm check:docs` builds the site and fails on a dead link. CI runs it.
- The site draws only the orchestrator's kind of Mermaid diagram, with the viewer's plugin (`packages/viewer/mermaid-diagram.ts`): the other types would add 2.8 MB.
- This repo's overlay makes the documentation part of every change, through its `context.sources` slot. The core is unchanged: another project keeps its documentation its own way.

Hosting the site online as well stays open.

## Consequences

- The package grows by about 5 MB unpacked: 2 MB of pages, the rest search index, framework and fonts.
- Every page ships in the public package, the ADRs and CONTRIBUTING with them, while this repo stays private (ADR-0035).
- A link to a file that is not a page leads to GitHub, which a reader outside the organisation cannot open. Built from a branch, it leads to the last release's tag.
