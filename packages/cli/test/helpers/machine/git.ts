import { execFileSync } from 'node:child_process'

// WARNING: on macOS, /usr/bin/git is an xcrun shim that starts the real git in a second process; this folder holds the real one.
export const gitDir = execFileSync('git', ['--exec-path'], { encoding: 'utf8' }).trim()

export const git = (cwd: string, ...args: string[]): string =>
  execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim()
