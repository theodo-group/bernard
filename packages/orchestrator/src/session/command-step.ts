import { parseJson } from '@bernard/contracts/json'
import { TicketRefSchema } from '@bernard/contracts/record/record'
import { COMMAND_EXIT, type CommandAnswer, CommandAnswerSchema } from '@bernard/contracts/step/command-answer'
import { TICKETS_STEP } from '@bernard/contracts/step/step'
import { messageOf } from '#orchestrator/error-message.ts'
import type { CommandRequest, StepOutcome } from '#orchestrator/step/step.ts'

const SIGNALS = 64
const SIGKILLED = COMMAND_EXIT.signalBase + 9

export type CommandResult =
  | { crash: string }
  | { outcome: StepOutcome; handoff: Record<string, unknown>; warning?: string }

export function commandOutcome(input: {
  code: number
  text: string
  request: Pick<CommandRequest, 'ref' | 'timeout'>
  resultFile: string
}): CommandResult {
  const { code, text, request, resultFile } = input
  const {
    ref: { actorId, step },
    timeout,
  } = request
  const readsTickets = step === TICKETS_STEP && actorId.ticket === undefined
  const crash = exitCrash(code, timeout)
  if (crash !== undefined) {
    return { crash }
  }
  const read = readAnswer(text, resultFile)
  if ('crash' in read) {
    return read
  }
  const answer = read.answer
  const result = resultOf(code)
  const failureClass = result === 'failed' ? (answer.failureClass ?? 'default') : undefined
  const error = answer.error ?? (result === 'passed' ? undefined : `the command exited with ${code}`)
  const refs = readsTickets && code === 0 ? readTickets(answer) : { tickets: undefined }
  if ('crash' in refs) {
    return refs
  }
  const { tickets } = refs
  return {
    outcome: {
      result,
      ...(tickets !== undefined && { tickets }),
      ...(failureClass !== undefined && { failureClass }),
      ...(error !== undefined && { error }),
      decisions: [],
    },
    handoff: answer.handoff ?? {},
    ...ignoredClassWarning(code, { step, answer }),
  }
}

function exitCrash(code: number, timeout: number): string | undefined {
  if (code === COMMAND_EXIT.timedOut) {
    return `the command crashed (exit ${code}): timed out after ${timeout / 1000} s`
  }
  if (code === SIGKILLED) {
    return `the command crashed (exit ${code}): killed, by the timeout of ${timeout / 1000} s or by SIGKILL`
  }
  if (
    code === COMMAND_EXIT.notExecutable ||
    code === COMMAND_EXIT.notFound ||
    (code > COMMAND_EXIT.signalBase && code <= COMMAND_EXIT.signalBase + SIGNALS)
  ) {
    return `the command crashed (exit ${code})`
  }
  return undefined
}

function readAnswer(text: string, file: string): { answer: CommandAnswer } | { crash: string } {
  if (text.trim() === '') {
    return { answer: {} }
  }
  try {
    return { answer: parseJson(CommandAnswerSchema, { text, file }) }
  } catch (error) {
    return {
      crash: `the command's result.json is invalid: ${messageOf(error)}`,
    }
  }
}

function readTickets(answer: CommandAnswer): { tickets: StepOutcome['tickets'] } | { crash: string } {
  if (answer.handoff?.tickets === undefined) {
    return { tickets: undefined }
  }
  const parsed = TicketRefSchema.array().safeParse(answer.handoff.tickets)
  if (!parsed.success) {
    return { crash: `the command's tickets are invalid: ${parsed.error.message}` }
  }
  return { tickets: parsed.data }
}

function resultOf(code: number): StepOutcome['result'] {
  if (code === 0) {
    return 'passed'
  }
  return code === COMMAND_EXIT.blocked ? 'blocked' : 'failed'
}

function ignoredClassWarning(code: number, { step, answer }: { step: string; answer: CommandAnswer }) {
  return code === 0 && answer.failureClass !== undefined
    ? { warning: `${step}: failureClass "${answer.failureClass}" ignored, the command passed` }
    : {}
}
