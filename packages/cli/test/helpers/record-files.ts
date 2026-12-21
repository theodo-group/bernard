import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'

/** The files as `Records.append` takes them: a base64 tar of their paths. */
export function filesOf(files: Record<string, string | Buffer>): string {
  const dir = mkdtempSync(join(tmpdir(), 'bernard-pack-'))
  for (const [path, content] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, path)), { recursive: true })
    writeFileSync(join(dir, path), content)
  }
  return execFileSync('tar', ['-c', '-C', dir, '--', ...Object.keys(files)], {
    // biome-ignore lint/style/noProcessEnv: tar runs on the machine's PATH, and COPYFILE_DISABLE keeps the tar of macOS from packing `._` files
    env: { ...process.env, COPYFILE_DISABLE: '1' },
    maxBuffer: 1 << 24,
  }).toString('base64')
}
