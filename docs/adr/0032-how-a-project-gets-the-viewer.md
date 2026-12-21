# How a project gets the viewer

Superseded by ADR-0035 · 2026-10-28

## Context

ADR-0031 built the run viewer's page into `dist/viewer/` and shipped it in the package. The page weighed 6.35 MB unpacked, 1.77 MB gzipped, 96% of the package. A project commits the package's tarball in `.factory/` (ADR-0023), so each upgrade added nearly 2 MB to its git history, for a page most of its team never opens.

## Criteria

1. **Light project history**: a project commits the package's tarball (ADR-0023), so each upgrade added nearly 2 MB to its git history, for a page most of its team never opens.
2. **One place a version lives**: until the package is on npm, a release of this repo is the one place a version lives (ADR-0023), and `gh` already reads it.
3. **Explicit about which viewer runs**: a silent fallback hides which viewer runs.

## Options

- **Keep shipping the page, only trimmed.** Half a megabyte per upgrade is still history a project keeps for a tool it can fetch (1).
- **The page downloaded from the release on demand.** The package leaves the page out (1), and the first `bernard view` of a version downloads it from the release with `gh`, as `install.sh` downloads the package (2). Which viewer is served is decided by where `bernard` runs, and neither falls back on the other (3). It needs `gh`, signed in, once per version.
- **Fetch the page from a CDN or npm at view time.** Until the package is on npm, a release of this repo is the one place a version lives (ADR-0023), and `gh` already reads it (2).
- **Serve the source's build when the release has no archive.** A silent fallback hides which viewer runs (3). `--viewer` makes the choice explicit.

## Comparison

| Option | 1. Light history | 2. One place | 3. Explicit viewer |
| --- | --- | --- | --- |
| Ship the trimmed page | 🟠 | 🟢 | 🟢 |
| Download from the release | 🟢 | 🟢 | 🟢 |
| Fetch from a CDN or npm | 🟢 | 🔴 | ⚪ |
| Fall back on the source's build | 🟢 | 🟢 | 🔴 |

🟢 meets · 🟠 partly, or at a cost · 🔴 fails · ⚪ not discussed

## Decision

The page downloaded from the release on demand. This amends the packaging consequence of ADR-0031:

- The package leaves `dist/viewer/` out. `pnpm pack` archives the page as `bernard-viewer-<version>.tgz` (`scripts/pack-viewer.sh`), which the Release workflow attaches to the release next to the package, and the package ships the archive's sha256 in `dist/viewer.sha256`.
- The first `bernard view` of an installed version downloads that archive with `gh release download`, as `install.sh` downloads the package, and keeps it in the user's cache, `$XDG_CACHE_HOME/bernard/viewer/<version>/` or `~/.cache/bernard/viewer/<version>/`, for every project on that version. It caches the archive only when its sha256 is the one the package ships, it holds only files and folders, and it has an `index.html`: a release asset can be replaced, the committed package cannot. The next `bernard view` serves the cache and needs no network.
- Which viewer is served is decided by where `bernard` runs, as `packages/cli/src/package.ts` decides the rest: from this repo's source, the `dist/viewer/` that `pnpm build` builds; from the package, the release's. Neither falls back on the other. `--viewer <dir>` serves the page in a folder instead, for a package of a version not released yet, such as the demo's.
- `bernard view` fails with what to do when `gh` is missing, signed out, or the release has no viewer archive.
- The build bundles only the kind of diagram the orchestrator draws, `MERMAID_DIAGRAM` in `packages/viewer/mermaid-diagram.ts`, which a test holds to what `packages/orchestrator/src/mermaid.ts` draws: Mermaid's other diagram types, its other layout engines and KaTeX are left out of the page, which brings it to about 2 MB unpacked, 0.5 MB gzipped.

## Consequences

- `bernard view` needs `gh`, signed in, once per version, where the rest of `bernard` needs it only to install. A team and its CI still install without `gh`, but each machine that views a version downloads it once.
- A release created without the archive cannot be viewed: `scripts/check-package.sh` fails if the package ships `dist/viewer/`, and the Release workflow builds the archive in the same job as the package.
- `pnpm demo:viewer` passes `--viewer` the `dist/viewer/` that the replay's `pnpm pack` built.
- Drawing another kind of Mermaid diagram in the viewer means allowing it in `packages/viewer/vite.config.ts`.
