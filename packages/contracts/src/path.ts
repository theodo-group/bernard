import { isAbsolute, relative, resolve } from 'node:path'

export function insideBase(path: string, what: string): string {
  const base = resolve('/base')
  const within = relative(base, resolve(base, path))
  if (
    path === '' ||
    isAbsolute(path) ||
    /^[A-Za-z]:/.test(path) ||
    path.split(/[\\/]/).includes('..') ||
    within === '' ||
    within.startsWith('..') ||
    isAbsolute(within)
  ) {
    throw new Error(`${what} ${JSON.stringify(path)} must be a relative path that stays inside its folder`)
  }
  return path
}
