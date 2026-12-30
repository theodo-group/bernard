# How the package is published

Accepted · 2026-10-30

## Context

ADR-0023 made each version a GitHub release of this repo, which a project downloaded with `gh` and committed in `.factory/`, until we had rights on an organisation of npmjs.com. We have them now on `theodo`.

## Criteria

1. **No token for client projects**: a restricted package would need an npm token for each developer and each CI of a client project, as ADR-0023 found for GitHub Packages.
2. **One place a version lives**: a version published in two places, or in two packages, has to be kept in step.
3. **`bernard view` just works**: a second package makes it fail until the project adds it, and a download on demand adds a cache at view time.
4. **Install size**: the viewer adds 2 MB unpacked to an install of about 28 MB.

## Options

- **The GitHub release as the source of a version, mirrored on npm.** A version would live in two places (2).
- **A public package on npmjs.com, with the viewer.** A project's developers and its CI install it from npmjs.com, or from their client's mirror of it, without access to this repo or `gh` (1). The GitHub release holds only the notes and the tag (2). `bernard view` serves the viewer the package ships, with no download, no `gh` and no cache (3), and the page adds 2 MB unpacked to an install of about 28 MB (4).
- **A restricted package.** Each developer and each CI of a client project would need an npm token, as ADR-0023 found for GitHub Packages (1).
- **The viewer in a second package, `@theodo/bernard-viewer`, that a project adds when it wants it.** It saves 7% of an install (4), for a second package to publish, a version to keep in step with the first (2), and a `bernard view` that fails until the project adds it (3).
- **The viewer downloaded from npm on demand, as ADR-0032 did from the release.** The same 7% (4), for a download and a cache at view time (3).

## Comparison

| Option | 1. No token | 2. One place | 3. `bernard view` works | 4. Install size |
| --- | --- | --- | --- | --- |
| The GitHub release, mirrored on npm | 🟢 | 🔴 | 🟢 | 🟠 |
| A public package, with the viewer | 🟢 | 🟢 | 🟢 | 🟠 |
| A restricted package | 🔴 | 🟢 | 🟢 | 🟠 |
| The viewer in a second package | 🟢 | 🟠 | 🔴 | 🟢 |
| The viewer downloaded on demand | 🟢 | 🟢 | 🟠 | 🟢 |

🟢 meets · 🟠 partly, or at a cost · 🔴 fails · ⚪ not discussed

## Decision

A public package on npmjs.com, with the viewer. This ADR holds two decisions: where a version is published, and that the package ships the run viewer. This supersedes ADR-0023, and ADR-0032 with it:

- `@theodo/bernard` is a public package on npmjs.com. A project pins an exact version and commits that pin, not the package. Its developers and its CI install it from npmjs.com, or from their client's mirror of it, without access to this repo.
- A release is still the pull request that bumps the version. Once it is merged, CI publishes it with npm's trusted publishing, so no npm token is stored anywhere. The GitHub release holds only the notes and the tag.
- The package ships the run viewer again. ADR-0032 left it out because a project committed the tarball of each version, which it no longer does. `bernard view` serves it, with no download and no cache.

## Consequences

- The package is public: anyone can read the bundled code, the core and the README on npmjs.com.
- Renovate and Dependabot follow a project's pin, as ADR-0011 meant them to.
- A version is published once: npm refuses it again, even unpublished. A release that went wrong is fixed by the next version.
- A pull request that changes the version by mistake publishes it on merge, as it already released it.
