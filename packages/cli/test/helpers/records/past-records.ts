import { mergedProject } from './merged-records.ts'
import { commitRecordsOnRemote } from './records-on-remote.ts'

export const PAST_AT = '2026-11-19T10:00:00.000Z'

const result = (step: string, { attempt = 1, ...outcome }: { attempt?: number; [field: string]: unknown } = {}) => ({
  at: PAST_AT,
  kind: 'result',
  step,
  attempt,
  outcome: { result: 'passed', openQuestions: [], ...outcome },
})

/** The lines of a feature of one ticket, delivered after its validate failed once, by actor. */
export function pastLines(pipeline: object): { feature: object[]; ticket: object[] } {
  return {
    feature: [
      { at: PAST_AT, kind: 'start', name: 'feature', pipeline },
      result('plan', { slug: 'invoice-export' }),
      result('tickets', { tickets: [{ id: '01', dependsOn: [] }] }),
    ],
    ticket: [
      result('implement'),
      result('validate', { result: 'failed', failureClass: 'checks-red', error: 'the types do not check' }),
      result('implement', { attempt: 2 }),
      result('validate', { attempt: 2 }),
      result('code-review'),
      result('pull-request'),
    ],
  }
}

const log = (lines: object[]) => lines.map((line) => `${JSON.stringify(line)}\n`).join('')

/** A project whose records branch holds a feature per pipeline. */
export async function pastProject(pipelines: Record<string, object>) {
  const scratch = await mergedProject({})
  commitRecordsOnRemote(scratch.cwd, {
    files: Object.fromEntries(
      Object.entries(pipelines).flatMap(([name, pipeline]) => {
        const { feature, ticket } = pastLines(pipeline)
        return [
          [`docs/features/${name}/.pipeline/feature/log.jsonl`, log(feature)],
          [`docs/features/${name}/.pipeline/01/log.jsonl`, log(ticket)],
        ]
      }),
    ),
    message: 'records of past versions',
  })
  return scratch
}
