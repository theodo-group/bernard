import type { ActorId } from '@bernard/contracts/actor-id'
import { AttemptRef } from '@bernard/contracts/step/attempt-ref'
import { slugOf } from '@bernard/orchestrator/feature/branch'
import { type ReadLine, settledOutcome } from '@bernard/orchestrator/record/layout'
import type { GitWork } from './git/git.ts'
import { findLeak, refuseLeak, stageAndShow } from './leaks.ts'
import { nameFeatureBranch, onAFeatureOrTicketBranch, PUSH } from './push-scripts.ts'
import { quote } from './shell.ts'

export function publishes(line: ReadLine): boolean {
  return (
    settledOutcome(line)?.outcome.result === 'passed' || (line.kind === 'event' && line.event.type === 'step.completed')
  )
}

export async function publishDocuments(work: GitWork, { actorId, line }: { actorId: ActorId; line: ReadLine }) {
  if (!publishes(line)) {
    return
  }
  const { context, turns } = work
  const { feature } = actorId
  const { features, secrets, onFatal } = context
  const folder = `${features}/${feature}`
  const settled = settledOutcome(line)
  const slug = settled === undefined ? undefined : slugOf(settled.outcome)
  // The branch's name is pushed like a file's: a slug that holds a secret is refused, not redacted.
  const [slugRule] = slug === undefined ? [] : secrets.scan(slug)
  if (slugRule !== undefined) {
    refuseLeak(onFatal, { file: '[branch name]', rule: slugRule })
  }
  // Staging and committing are one turn, so that no other git work slips between the scan and the commit.
  await turns.gitTurn(
    { actorId },
    {
      kind: 'push',
      work: async (shell) => {
        const staged = await shell([`mkdir -p ${quote(folder)}`, stageAndShow(folder)].join('\n'))
        const [head = '', tree = ''] = staged.split('\n', 2)
        const leak = findLeak(staged, secrets.scan)
        if (leak !== undefined) {
          refuseLeak(onFatal, leak)
        }
        // The tree that was scanned is committed, not the working tree, which a session may still be writing in.
        const message = quote(
          `chore(pipeline): publish the documents of ${settled === undefined ? feature : AttemptRef.labelOf(settled)}`,
        )
        // An unset key makes git exit 1.
        const signs = (await shell('git config --bool commit.gpgsign || true')).trim() === 'true'
        await shell(
          [
            onAFeatureOrTicketBranch(context.naming, feature),
            `if [ ${quote(tree)} != "$(git rev-parse ${quote(`${head}^{tree}`)})" ]; then`,
            `  commit=$(git commit-tree${signs ? ' -S' : ''} ${quote(tree)} -p ${quote(head)} -m ${message})`,
            `  git update-ref -m ${message} HEAD "$commit" ${quote(head)}`,
            'fi',
            `git reset -q -- ${quote(folder)}`,
            ...nameFeatureBranch(context.naming, { feature, slug }),
            PUSH,
          ].join('\n'),
        )
      },
    },
  )
}
