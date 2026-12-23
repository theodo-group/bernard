import { mkdtempSync, realpathSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

// WARNING: on macOS the temporary folder is behind a symlink (/var is /private/var), and a shell's $PWD and pwd resolve it: a path a test builds from a folder must already be resolved to equal one a command reports.
export const tempFolder = (prefix: string): string => realpathSync(mkdtempSync(join(tmpdir(), prefix)))
