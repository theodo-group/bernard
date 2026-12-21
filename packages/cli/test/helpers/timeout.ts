import { execFileSync } from 'node:child_process'
import { dirname } from 'node:path'

// WARNING: the local runner needs a `timeout` that takes `-s` and `-k`, which Homebrew's coreutils puts in /opt/homebrew/bin on Apple silicon, outside the PATH the tests build.
export const timeoutDir = dirname(execFileSync('bash', ['-c', 'command -v timeout'], { encoding: 'utf8' }).trim())
