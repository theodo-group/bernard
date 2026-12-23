import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { parseJson } from '@bernard/contracts/json'
import type { CommandAnswer } from '@bernard/contracts/step/command-answer'
import { StepRequestJsonSchema } from '@bernard/contracts/step/step-request'
import { usage } from './usage.ts'

export function requestOf({ command, pipeline }: { command: string; pipeline: string }) {
  const file = process.env.BERNARD_REQUEST
  if (file === undefined) {
    usage(`bernard ${command} runs as a command step of the ${pipeline} pipeline: $BERNARD_REQUEST is not set`)
  }
  return parseJson(StepRequestJsonSchema, { text: readFileSync(file, 'utf8'), file })
}

export function writeAnswer(answer: CommandAnswer): void {
  const dir = process.env.BERNARD_HANDOFF_DIR
  if (dir === undefined) {
    return
  }
  mkdirSync(dir, { recursive: true })
  writeFileSync(join(dir, 'result.json'), JSON.stringify(answer))
}
