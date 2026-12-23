import type { ActorRef } from '@bernard/contracts/actor-ref'
import type { AppendRecord } from '@bernard/orchestrator/ports'
import { attemptDir, type RecordLine } from '@bernard/orchestrator/record/layout'
import { messageOf } from '#cli/errors.ts'
import type { RecordsPort } from '#cli/records/port.ts'
import type { Runner } from '#cli/runners/runner.ts'

export function appendThroughRecords({
  runner,
  records,
  features,
  warn,
}: {
  runner: Pick<Runner, 'readyWorkingCopy' | 'packFiles' | 'publishDocuments'>
  records: Pick<RecordsPort, 'append'>
  features: string
  warn: (line: string) => void
}): AppendRecord {
  const filesOf = async (ref: ActorRef, line: RecordLine): Promise<string | undefined> => {
    if (line.kind !== 'result' && line.kind !== 'scope' && line.kind !== 'crash') {
      return undefined
    }
    const dir = attemptDir(features, { ref, step: line.step, attempt: line.attempt })
    // Warning: a working copy that cannot be reached, which may be why the attempt crashed, must not lose its line.
    return runner.packFiles(ref, dir).catch((error: unknown) => {
      warn(`${dir}: the files of the attempt are not recorded: ${messageOf(error)}`)
      return undefined
    })
  }

  return async (ref, line) => {
    if (line.kind === 'start') {
      await runner.readyWorkingCopy({ ref, baseBranch: line.pipeline.baseBranch })
    }
    // A refused or failed publish must leave no passed line, so that resume runs the step again.
    if (ref.ticket === undefined) {
      await runner.publishDocuments(ref.feature, line)
    }
    await records.append(ref, { line, files: await filesOf(ref, line) })
  }
}
