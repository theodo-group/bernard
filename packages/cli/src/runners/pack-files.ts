import type { ActorId } from '@bernard/contracts/actor-id'
import type { GitWork } from './git/git.ts'
import { quote } from './shell.ts'

export function packFiles({ turns }: GitWork, { actorId, dir }: { actorId: ActorId; dir: string }): Promise<string> {
  return turns.git(
    { actorId },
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
