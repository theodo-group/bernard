import type { GitWork } from './git/git.ts'
import type { WorkingCopyRef } from './git/working-copy-ref.ts'
import { quote } from './shell.ts'

export async function placeFile(
  { turns }: GitWork,
  { checkout, path, content }: { checkout: WorkingCopyRef; path: string; content: string },
): Promise<void> {
  await turns.git(checkout, {
    kind: 'other',
    script: [
      `mkdir -p "$(dirname ${quote(path)})"`,
      `tmp=$(mktemp "$(dirname ${quote(path)})/.place.XXXXXX")`,
      `printf '%s' ${quote(Buffer.from(content).toString('base64'))} | base64 -d > "$tmp"`,
      `mv -f "$tmp" ${quote(path)}`,
    ].join('\n'),
  })
}
