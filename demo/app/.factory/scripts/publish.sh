#!/usr/bin/env bash
# The demo's `bernard ready-for-review`: with no forge, a pull request is the pushed branch and `describe`'s handoff, so it
# makes the branch ready by merging its base, playing the CI and pushing it (IDR steps-and-endings).
# shellcheck disable=SC2154
set -euo pipefail
# shellcheck source=/dev/null
source "$(dirname "${BASH_SOURCE[0]}")/delivery.sh"

prepare
merge_base
play_ci
push_branch
echo "$branch is ready for review against $base"
