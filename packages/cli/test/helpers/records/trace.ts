import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { type PastTraceEvent, parseTraceLine } from '@bernard/contracts/record/trace'

export type StepEnd = Extract<PastTraceEvent, { type: 'step.end' }>

export function traceOf(cwd: string): PastTraceEvent[] {
  const runs = join(cwd, 'tmp/factory/runs')
  const [run] = readdirSync(runs)
  return readFileSync(join(runs, run ?? '', 'events.jsonl'), 'utf8')
    .trim()
    .split('\n')
    .flatMap((line) => parseTraceLine(line) ?? [])
}

export function stepEnds(cwd: string, step: string): StepEnd[] {
  return traceOf(cwd).filter((event): event is StepEnd => event.type === 'step.end' && event.step === step)
}
