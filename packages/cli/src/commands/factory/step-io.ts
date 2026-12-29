import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { type EnvSpec, readEnv } from '@bernard/contracts/env'
import { parseJson } from '@bernard/contracts/json'
import type { CommandAnswer } from '@bernard/contracts/step/command-answer'
import { StepRequestJsonSchema } from '@bernard/contracts/step/step-request'
import { usage } from '#cli/commands/line/usage.ts'

export const STEP_ENV = {
  request: { name: 'BERNARD_REQUEST', secret: false },
  handoffDir: { name: 'BERNARD_HANDOFF_DIR', secret: false },
} as const satisfies EnvSpec

export function requestOf({ command, pipeline }: { command: string; pipeline: string }) {
  const { request: file } = readEnv(STEP_ENV, process.env)
  if (file === undefined) {
    usage(`bernard ${command} runs as a command step of the ${pipeline} pipeline: $BERNARD_REQUEST is not set`)
  }
  return parseJson(StepRequestJsonSchema, { text: readFileSync(file, 'utf8'), file })
}

export function writeAnswer(answer: CommandAnswer): void {
  const { handoffDir: dir } = readEnv(STEP_ENV, process.env)
  if (dir === undefined) {
    return
  }
  mkdirSync(dir, { recursive: true })
  writeFileSync(join(dir, 'result.json'), JSON.stringify(answer))
}
