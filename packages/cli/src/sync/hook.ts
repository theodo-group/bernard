import { realpathSync } from 'node:fs'
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from 'node:path'
import { editedFile } from '@bernard/harness-claude-code/sync-hook'
import { LOCK_FILE } from '#cli/factory-lock.ts'
import { type SyncReport, sync } from './sync.ts'

export interface SyncOnEditOptions {
  cwd: string
  payload: string
  coreDir?: string
}

export async function syncOnEdit({ cwd, payload, ...options }: SyncOnEditOptions): Promise<SyncReport | undefined> {
  const root = resolve(cwd)
  const edited = editedFile(payload)
  if (edited === undefined || !editsOverlay(root, resolve(edited.cwd ?? root, edited.path))) {
    return undefined
  }
  return sync({ ...options, cwd: root })
}

// Warning: compares the path as given, resolved through symlinks, and with only its folder resolved, against `.factory/`
// as given and resolved, so that a symlinked project root, `.factory/`, folder or overlay file still counts, and a `..`
// or a sibling such as `.factory-old/` never does.
function editsOverlay(root: string, file: string): boolean {
  const overlays = spellings(join(root, '.factory'))
  return spellings(file).some((path) =>
    overlays.some((overlay) => {
      const within = relative(overlay, path)
      if (within === '' || isAbsolute(within)) {
        return false
      }
      const [first] = within.split(sep)
      return first !== '..' && first !== 'node_modules' && within !== LOCK_FILE
    }),
  )
}

function spellings(path: string): string[] {
  const folder = real(dirname(path))
  const all = [path, real(path), folder === undefined ? undefined : join(folder, basename(path))]
  return [...new Set(all.filter((spelling) => spelling !== undefined))]
}

function real(path: string): string | undefined {
  try {
    return realpathSync(path)
  } catch {
    return undefined
  }
}
