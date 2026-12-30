#!/usr/bin/env bash
# Installs the factory's package in a project outside this repo, as getting-started.md does from npm, and runs it there:
# init, sync, a type check of the project's config, as an ES module, against the package's types, then a fresh install
# from what the project commits, as a teammate or its CI gets it.
set -euo pipefail
repo="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
project="$(mktemp -d)"
packed="$(mktemp -d)"
trap 'rm -rf "$project" "$packed"' EXIT
cd "$project"

pnpm --dir "$repo" pack --pack-destination "$packed" >/dev/null
tar -tzf "$packed"/theodo-bernard-*.tgz | grep '^package/dist/viewer/index.html$' >/dev/null ||
  { echo "✗ the package lacks dist/viewer/, which bernard view serves (ADR-0035)" >&2; exit 1; }
tar -tzf "$packed"/theodo-bernard-*.tgz | grep '^package/dist/docs/index.html$' >/dev/null ||
  { echo "✗ the package lacks dist/docs/, which bernard view serves under /docs/ (ADR-0037)" >&2; exit 1; }
tar -tzf "$packed"/theodo-bernard-*.tgz | grep '^package/dist/docs/screenshots/.*\.png$' >/dev/null ||
  { echo "✗ the package lacks the viewer's screenshots in dist/docs/screenshots/" >&2; exit 1; }
tar -tzf "$packed"/theodo-bernard-*.tgz | grep '^package/core/scripts/build-bundle.mjs$' >/dev/null ||
  { echo "✗ the package lacks core/scripts/build-bundle.mjs, which bernard review-bundle runs" >&2; exit 1; }
tar -tzf "$packed"/theodo-bernard-*.tgz | grep '^package/CHANGELOG.md$' >/dev/null ||
  { echo "✗ the package lacks CHANGELOG.md, which bernard sync points an upgraded project to" >&2; exit 1; }
tar -tzf "$packed"/theodo-bernard-*.tgz | grep '^package/LICENSE$' >/dev/null ||
  { echo "✗ the package lacks LICENSE, which Apache 2.0 asks to ship (ADR-0070)" >&2; exit 1; }
tar -tzf "$packed"/theodo-bernard-*.tgz | grep '^package/NOTICE$' >/dev/null ||
  { echo "✗ the package lacks NOTICE, which Apache 2.0 asks to ship (ADR-0070)" >&2; exit 1; }
tar -tzf "$packed"/theodo-bernard-*.tgz | grep '^package/dist/.*\.d\.mts$' |
  xargs tar -xzOf "$packed"/theodo-bernard-*.tgz | grep '/\*\* The command that runs your checks' >/dev/null ||
  { echo "✗ the package's types lack the descriptions of the slots, which an editor shows" >&2; exit 1; }
mkdir .factory
pnpm --dir .factory --ignore-workspace add -E "$packed"/theodo-bernard-*.tgz >/dev/null

bernard=.factory/node_modules/.bin/bernard
"$bernard" init --harness claude-code --forge github --name "Package check"
"$bernard" sync
"$repo/node_modules/.bin/tsc" --noEmit --strict --module nodenext --moduleResolution nodenext --verbatimModuleSyntax \
  .factory/factory.config.ts .factory/pipelines.ts

rm -rf .factory/node_modules
pnpm --dir .factory --ignore-workspace install --frozen-lockfile >/dev/null
"$bernard" sync --check
echo "✓ the package installs and runs in a project outside this repo"
