#!/usr/bin/env bash
# Has git run the hooks of .githooks/, on each `pnpm install` (the `prepare` script). Never fails the install.
root="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
git -C "$root" config core.hooksPath .githooks 2>/dev/null
exit 0
