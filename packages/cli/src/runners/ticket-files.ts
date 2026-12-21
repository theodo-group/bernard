import type { FeatureName, TicketId } from '@bernard/contracts/ids'
import type { GitWork } from './git/git.ts'
import { quote } from './shell.ts'

export async function readTicketFileOf(
  { context: { features }, turns: { git } }: GitWork,
  { feature, ticket }: { feature: FeatureName; ticket: TicketId },
): Promise<string | undefined> {
  const folder = `${features}/${feature}/tickets`
  const text = await git(
    { feature },
    {
      kind: 'other',
      script: [
        `for file in ${quote(`${folder}/${ticket}.md`)} ${quote(`${folder}/${ticket}-`)}*.md; do`,
        '  if [ -f "$file" ]; then cat -- "$file"; exit 0; fi',
        'done',
      ].join('\n'),
    },
  )
  return text.trim() === '' ? undefined : text
}
