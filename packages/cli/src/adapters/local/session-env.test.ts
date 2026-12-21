import { describe, expect, it } from 'vitest'
import { sessionEnv } from './session-env.ts'

const WINDOWS_NAMES = [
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
const bin = '/repo/.factory/node_modules/.bin'

describe('the local runner session environment', () => {
  it('keeps each Windows variable when all are set', () => {
    const env = Object.fromEntries(WINDOWS_NAMES.map((name) => [name, `${name}-value`]))
    expect(sessionEnv(env, { root: '/repo', platform: 'linux' })).toEqual({ ...env, PATH: bin })
  })

  it('leaves the unset Windows variables out', () => {
    expect(sessionEnv({ SYSTEMROOT: 'x' }, { root: '/repo', platform: 'linux' })).toEqual({
      SYSTEMROOT: 'x',
      PATH: bin,
    })
  })

  it('falls back to another case on win32 when the exact name is unset', () => {
    expect(sessionEnv({ PATH: undefined, Path: 'C:\\bin' }, { root: '/repo', platform: 'win32' }).PATH).toBe(
      `${bin};C:\\bin`,
    )
  })

  it('finds a name whatever its case on win32 and keeps it under its canonical name', () => {
    const result = sessionEnv({ Path: 'C:\\bin', SystemRoot: 'C:\\Windows' }, { root: '/repo', platform: 'win32' })
    expect(result.SYSTEMROOT).toBe('C:\\Windows')
    expect(result.PATH).toBe(`${bin};C:\\bin`)
    expect(result).not.toHaveProperty('Path')
    expect(result).not.toHaveProperty('SystemRoot')
  })

  it('skips an unset variant of a name on win32 for a set one', () => {
    expect(sessionEnv({ Path: undefined, path: 'C:\\bin' }, { root: '/repo', platform: 'win32' }).PATH).toBe(
      `${bin};C:\\bin`,
    )
  })

  it('prefers the exact name on win32 when both cases are set', () => {
    expect(sessionEnv({ Path: 'lower', PATH: 'upper' }, { root: '/repo', platform: 'win32' }).PATH).toBe(`${bin};upper`)
  })

  it('does not match a mixed-case name on linux', () => {
    const result = sessionEnv({ Path: '/usr/bin', SystemRoot: '/x' }, { root: '/repo', platform: 'linux' })
    expect(result).toEqual({ PATH: bin })
  })

  it('joins the PATH with ; on win32', () => {
    expect(sessionEnv({ PATH: 'C:\\bin' }, { root: '/repo', platform: 'win32' }).PATH).toBe(`${bin};C:\\bin`)
  })

  it('joins the PATH with : on linux', () => {
    expect(sessionEnv({ PATH: '/usr/bin' }, { root: '/repo', platform: 'linux' }).PATH).toBe(`${bin}:/usr/bin`)
  })

  it('has the bin alone for a PATH that is not set', () => {
    expect(sessionEnv({}, { root: '/repo', platform: 'linux' }).PATH).toBe(bin)
    expect(sessionEnv({}, { root: '/repo', platform: 'win32' }).PATH).toBe(bin)
  })

  it('drops a tracker token', () => {
    const result = sessionEnv({ PATH: '/usr/bin', JIRA_API_TOKEN: 'secret' }, { root: '/repo', platform: 'linux' })
    expect(result).not.toHaveProperty('JIRA_API_TOKEN')
  })
})
