import type { ChildProcess } from 'node:child_process'
import { existsSync, readFileSync, watch } from 'node:fs'
import { dirname } from 'node:path'
import { heard, type Subscribe } from '@bernard/testing/waits'

// WARNING: on macOS, a folder's watcher misses the changes made while another watcher of the process opens or closes, and nothing tells which: without a check now and then, a wait on the last change of a test would hang.
const MISSED_CHANGES_MS = 1_000

function existing(folder: string): string {
  return existsSync(folder) ? folder : existing(dirname(folder))
}

function watchClosest(folder: string, { deep, changed }: { deep: boolean; changed: () => void }) {
  for (;;) {
    const watched = existing(folder)
    try {
      return { watched, watcher: watch(watched, { recursive: deep }, changed) }
    } catch (error) {
      // WARNING: a run may remove the folder between the two calls: its closest parent is then another one.
      if (!(error instanceof Error && 'code' in error && error.code === 'ENOENT')) {
        throw error
      }
    }
  }
}

export function changesIn(folder: string, { deep = false }: { deep?: boolean } = {}): Subscribe {
  return (changed) => {
    let { watched, watcher } = watchClosest(folder, { deep, changed: check })
    function check() {
      if (existing(folder) !== watched) {
        watcher.close()
        ;({ watched, watcher } = watchClosest(folder, { deep, changed: check }))
      }
      changed()
    }
    const missed = setInterval(check, MISSED_CHANGES_MS)
    return () => {
      clearInterval(missed)
      watcher.close()
    }
  }
}

export function outputOf(process: ChildProcess): Subscribe {
  return (changed) => {
    process.stdout?.on('data', changed)
    process.stderr?.on('data', changed)
    process.once('close', changed)
    return () => {
      process.stdout?.off('data', changed)
      process.stderr?.off('data', changed)
      process.off('close', changed)
    }
  }
}

export function anyOf(...all: Subscribe[]): Subscribe {
  return (changed) => {
    const unsubscribes = all.map((subscribe) => subscribe(changed))
    return () => {
      for (const unsubscribe of unsubscribes) {
        unsubscribe()
      }
    }
  }
}

export function seen(folder: string, condition: () => boolean | Promise<boolean>): Promise<void> {
  return heard(condition, { what: () => `${condition} in ${folder}`, subscribe: changesIn(folder) })
}

// WARNING: a file written in several times needs `whole`, or the text returned may be its first part only.
export async function written(file: string, whole: (text: string) => boolean = (text) => text !== ''): Promise<string> {
  const textOf = () => (existsSync(file) ? readFileSync(file, 'utf8') : '')
  let text = ''
  await heard(
    () => {
      text = textOf()
      return whole(text)
    },
    { what: () => `${file} to be written, which holds: ${textOf()}`, subscribe: changesIn(dirname(file)) },
  )
  return text
}
