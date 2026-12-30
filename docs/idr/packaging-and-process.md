# Packaging and process

What the factory ships as, how a version is released, when code comes in, what the product is called and how its documentation is served.

- **A project installs and updates it**: [Install the factory](../getting-started.md#1-install-the-factory) and [Update the factory](../getting-started.md#update-the-factory).
- **A contributor works on it**: [The package](../../CONTRIBUTING.md#the-package), [Release](../../CONTRIBUTING.md#release) and [Checks](../../CONTRIBUTING.md#checks).
- **Its words**: [the factory's structure](../glossary/factory-structure.md).

## The package

- The root of the repo is the one published package, `@theodo/bernard`. The core, the orchestrator, the adapters and the harnesses share its version (ADR-0011).
- A project installs it in `.factory/`, pins an exact version and commits the pin, not the package.
- `@theodo/bernard/config` exports the core's own `z`, which a project declares its handoffs with.
- It is public on npmjs.com: installing it takes no npm token and no access to this repo (ADR-0035).
- The workspace packages, `@bernard/*`, are private. None is published: what the package needs of them is built into it.

| It ships | What it is |
| --- | --- |
| `dist/bin.mjs` | The `bernard` CLI |
| `dist/config.mjs`, `dist/prompts.mjs` | What a project's config imports, with their types |
| `dist/viewer/`, `dist/docs/` | The run viewer's page and the documentation site (ADR-0035, ADR-0037) |
| `core/` | The scripts the core's prompts run, and the reference Coder template |
| `fixtures/starters/<forge>/` | What `bernard init` copies |
| `CHANGELOG.md` | What each version changes for a project |
| `LICENSE`, `NOTICE` | The license (ADR-0070) |

- The `dependencies` of the root are installed, not bundled. The build of the CLI and of the config modules fails on any other third-party package it would bundle. The viewer's and the site's builds bundle theirs.
- A third-party package in the `dependencies` of a workspace package, the site's apart, is also in the catalog, the root's `dependencies` and `neverBundle`.
- The release, and CI on a change of code, pack it and install it in a project outside the repo, which runs `init` and `sync` and type-checks its config.
- From the repo's source, `bernard view` serves what `pnpm build` built. It warns when the viewer's sources changed since, not the documentation's.

## A release

- A push to `main` that changes `package.json` releases its version, unless the tag `vX.Y.Z` exists (ADR-0035).
- `CHANGELOG.md` has a section per version, pre-releases included, on what changed since the version before it: `Upgrade`, the steps in `.factory/`, then `Highlights`.
- `pnpm check changelog` and the workflow fail when the section of `package.json`'s version misses either, or leaves it empty.
- The workflow checks the changelog, the sync and the package, rewrites the README for npm, packs, publishes, then installs the version from npm.
- It runs neither the repo's lint, nor its type check, nor its tests.
- The GitHub release and its tag come last. A run that failed before them is finished by running it again: a version already on npm is not published again.
- It publishes with npm's trusted publishing: no npm token is stored.
- A version with a suffix goes under the dist-tag `next`, as a GitHub pre-release. Any other goes under `latest`.
- The GitHub release holds the tag and the notes, the version's section then GitHub's list of the merged pull requests, with no file attached.

## When code lands

- A contract, schema or helper comes in when production source uses it. A test is not a consumer (ADR-0013).
- The helpers of `@bernard/testing` serve tests: a knip run of their own counts tests as consumers.
- `pnpm check knip` fails on an unused file, export, type or dependency, and on an unlisted one. It reads the source of `packages/`, not their tests and side scripts, nor `scripts/` or `.factory/`.
- The baseline is `ignoreIssues` in `knip.json`. A change that adds an `ignore` entry to the file fails `pnpm check knip-baseline`; a moved file keeps its entry.
- The arrow-return-type rule has a baseline too: the `!` entries of its override in `biome.json`. A change that adds one fails `pnpm check arrow-baseline`; a moved file keeps its entry.
- A file of the baseline is ignored whole, for the kinds listed: a new unused export in it goes unseen.
- The exports of `@theodo/bernard/config`, which projects import from outside the repo, are in the baseline. Those of `@theodo/bernard/prompts` are tagged `@public`, which exempts them and which the baseline check does not count.

## The name

| What | Is called |
| --- | --- |
| The product, in the README, the viewer, the documentation site and the header of the files `bernard sync` renders | Bernard the taktician |
| The product, in the French texts of the viewer | Bernard le tacticien |
| The CLI | `bernard` |
| The published package | `@theodo/bernard` |
| The workspace packages | `@bernard/*` |
| A project's folder of its overlay | `.factory/` |

- "Factory" stays the word for the core, the overlays and the pipeline (ADR-0018).

## The documentation

- The site is VitePress on the repo's own markdown: there is no second copy of a page (ADR-0037).
- `bernard view` serves it under `/docs/`, next to the run viewer, for the version the project pins. No workflow hosts it online.
- A link to a file that is not a page opens it on GitHub, at the tag of the version in `package.json`.
- The build fails on a link to a missing file, and on a markdown file neither listed as a page nor excluded. CI builds it in `pnpm check site`.
- What makes a page and how its markdown reads: [the site's README](../../packages/docs/README.md).
- A change here keeps the documentation in step ([How a change lands](../../CONTRIBUTING.md#how-a-change-lands)). For another project, the core only says where documentation goes when a feature is split.

## Open source

- The repo and the package are under Apache 2.0, with no CLA and no DCO (ADR-0070).
- The core names no client and no project ([writing rules](../../core/README.md#writing-rules)).
- It holds no migration knowledge: a project brings its own through its overlay (ADR-0070).
- CI scans the history for secrets, with gitleaks.

## Where it lives

- `package.json`, `tsdown.config.ts`, `pnpm-workspace.yaml`: the package, its contents and its dependencies.
- `packages/cli/src/package.ts`: where the CLI finds the version, `core/`, the starters, the viewer and the site.
- `.github/workflows/release.yml`, `scripts/release.ts`, `scripts/changelog.ts`, `scripts/checks/changelog.ts`: the release and its changelog.
- `.github/workflows/ci.yml`, `scripts/checks/package.sh`: the checks of the package and the secrets.
- `scripts/checks/dependencies.ts`, `scripts/checks/knip-baseline.ts`, `scripts/checks/arrow-baseline.ts`, `knip.json`, `knip.testing.json`: the dependencies and the unused code.
- `packages/docs/.vitepress/config.ts`, `packages/docs/npm-readme.ts`: the site and npm's README.
- `packages/cli/src/viewer/view.ts`: what `bernard view` serves.
- `LICENSE`, `NOTICE`: the license.

## Decisions

- [ADR-0011](../adr/0011-how-the-factory-is-packaged-and-versioned.md): one npm package, one version.
- [ADR-0013](../adr/0013-when-code-lands.md): code comes in with its production consumer.
- [ADR-0018](../adr/0018-the-products-name.md): Bernard the taktician, keeping `.factory/`.
- [ADR-0035](../adr/0035-how-the-package-is-published.md): a public package on npmjs.com, with the viewer in it.
- [ADR-0037](../adr/0037-how-a-team-reads-the-factorys-documentation.md): a site shipped in the package, and documentation in every change of this repo.
- [ADR-0070](../adr/0070-what-bernard-ships-as-open-source.md): a generic core, Apache 2.0, a fresh public repo.
