// biome-ignore-all lint/plugin/env-read: the names are looked up without regard to case, which `readEnv` does not do
import { join, posix, win32 } from 'node:path'
import { readEnv, variablesOf } from '@bernard/contracts/env'
import { FORGE_ENV } from './env.ts'

/** The variables of the machine a session keeps, for its tools, git and its SSH agent among them. */
const MACHINE_VARIABLES = [
  'PATH',
  'HOME',
  'USER',
  'LOGNAME',
  'SHELL',
  'TMPDIR',
  'LANG',
  'LC_ALL',
  'TERM',
  'SSH_AUTH_SOCK',
  'PATHEXT',
  'SYSTEMROOT',
  'SYSTEMDRIVE',
  'WINDIR',
  'COMSPEC',
  'USERPROFILE',
  'APPDATA',
  'LOCALAPPDATA',
  'PROGRAMDATA',
  'PROGRAMFILES',
  'PROGRAMFILES(X86)',
  'TEMP',
  'TMP',
]

/**
 * The environment of a session, of a worktree's setup and of the runner's git: the machine's variables, the forges'
 * sign-in, and the driver's credentials the
 * session's script exports. The rest of the factory's environment, such as a tracker's token, stays out of the
 * sessions, which read text an attacker may write. The `bernard` the checkout installed in `.factory/` comes first
 * on the PATH: a worktree has only the files its branch tracks, and the `pull-request` skill runs `bernard`.
 */
export function sessionEnv(
  env: Record<string, string | undefined>,
  { root, platform = process.platform }: { root: string; platform?: NodeJS.Platform },
): Record<string, string> {
  // Warning: Windows names its variables without regard to case, and a copy of process.env no longer hides it.
  const keyOf = (name: string) =>
    env[name] !== undefined || platform !== 'win32'
      ? name
      : Object.keys(env).find((key) => key.toUpperCase() === name && env[key] !== undefined)
  const machine = Object.fromEntries(
    MACHINE_VARIABLES.flatMap((name) => {
      const key = keyOf(name)
      return key === undefined || env[key] === undefined ? [] : [[name, env[key]]]
    }),
  )
  const bin = join(root, '.factory/node_modules/.bin')
  const separator = platform === 'win32' ? win32.delimiter : posix.delimiter
  const forge = variablesOf(FORGE_ENV, readEnv(FORGE_ENV, env))
  return { ...machine, ...forge, PATH: machine.PATH === undefined ? bin : `${bin}${separator}${machine.PATH}` }
}
