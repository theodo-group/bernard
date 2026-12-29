import type { ChildProcess } from 'node:child_process'
import { existsSync, readFileSync, watch } from 'node:fs'
import { dirname } from 'node:path'

export interface Changes {
  next: () => Promise<void>
  close: () => void
}

export function changesOf(process: ChildProcess, folders: string[]): Changes {
  let heard = Promise.withResolvers<void>()
  const wake = () => heard.resolve()
  const watchers = folders.map((folder) => watch(folder, wake))
  process.stdout?.on('data', wake)
  process.stderr?.on('data', wake)
  process.once('close', wake)
  return {
    // WARNING: called before the check, so that a change during the check is not lost.
    next: () => {
      heard = Promise.withResolvers<void>()
      return heard.promise
    },
    close: () => {
      for (const watcher of watchers) {
        watcher.close()
      }
      process.stdout?.off('data', wake)
      process.stderr?.off('data', wake)
      process.off('close', wake)
    },
  }
}

export async function written(file: string): Promise<string> {
  const heard = Promise.withResolvers<string>()
  const check = () => {
    const text = existsSync(file) ? readFileSync(file, 'utf8') : ''
    if (text !== '') {
      heard.resolve(text)
    }
  }
  const watcher = watch(dirname(file), check)
  check()
  try {
    return await heard.promise
  } finally {
    watcher.close()
  }
}
