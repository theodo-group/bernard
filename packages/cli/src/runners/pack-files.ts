import type { ActorRef } from '@bernard/contracts/actor-ref'
import type { GitWork } from './git/git.ts'
import { quote } from './shell.ts'

export function packFiles({ turns }: GitWork, { ref, dir }: { ref: ActorRef; dir: string }): Promise<string> {
  return turns.git(
    { ref },
    {
      kind: 'record',
      script: [
        `if [ ! -d ${quote(dir)} ]; then exit 0; fi`,
        // Warning: without COPYFILE_DISABLE, the tar of macOS packs each file's extended attributes as a `._` file beside it. Other tars ignore it.
        `COPYFILE_DISABLE=1 tar -c -- ${quote(dir)} | base64 | tr -d '\\n'`,
      ].join('\n'),
    },
  )
}
