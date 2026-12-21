import { existsSync, readdirSync, readFileSync, rmdirSync, rmSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { parseJson } from '@bernard/contracts/json'
import { insideBase } from '@bernard/contracts/path'
import { z } from 'zod'
import type { TARGETS } from './targets.ts'

export function collectFiles(
  emitted: ReturnType<(typeof TARGETS)[keyof typeof TARGETS]['emit']>,
  root: string,
): { files: Map<string, string>; merged: Set<string> } {
  const files = new Map<string, string>()
  // A merged file keeps the project's own content, so sync never refuses it.
  const merged = new Set<string>()
  for (const file of emitted) {
    if (files.has(file.path)) {
      throw new Error(`two generated files share the path ${file.path}`)
    }
    if ('content' in file) {
      files.set(file.path, file.content)
    } else {
      files.set(file.path, json(file.mergeJson(readJson(join(root, file.path)))))
      merged.add(file.path)
    }
  }
  return { files, merged }
}

export function read(path: string): string | undefined {
  return existsSync(path) ? readFileSync(path, 'utf8') : undefined
}

function readJson(path: string): unknown {
  const text = read(path)
  return text === undefined ? undefined : parseJson(z.unknown(), { text, file: path })
}

export function json(value: unknown): string {
  return `${JSON.stringify(value, null, 2)}\n`
}

export function removeWithEmptyParents(root: string, path: string): void {
  rmSync(join(root, insideBase(path, 'the lock file entry')), { force: true })
  for (let dir = dirname(join(root, path)); dir.startsWith(root) && dir !== root; dir = dirname(dir)) {
    if (!existsSync(dir) || readdirSync(dir).length > 0) {
      break
    }
    rmdirSync(dir)
  }
}
