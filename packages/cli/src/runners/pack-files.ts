import type { RecordOwner } from '@bernard/orchestrator/record/layout'
import type { GitWork } from './git/git.ts'
import { quote } from './shell.ts'

export function packFiles({ turns }: GitWork, { owner, dir }: { owner: RecordOwner; dir: string }): Promise<string> {
  return turns.git(owner, {
    kind: 'record',
    script: [
      `if [ ! -d ${quote(dir)} ]; then exit 0; fi`,
      // Warning: without COPYFILE_DISABLE, the tar of macOS packs each file's extended attributes as a `._` file beside it. Other tars ignore it.
      `COPYFILE_DISABLE=1 tar -c -- ${quote(dir)} | base64 | tr -d '\\n'`,
    ].join('\n'),
  })
}
