import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import type { CiRedHandoffSchema } from '@bernard/contracts/handoffs/ci-red'
import { DESCRIBE_HANDOFF } from '@bernard/contracts/handoffs/describe'
import type { BranchName, FeatureName, TicketId } from '@bernard/contracts/ids'
import { parseJson } from '@bernard/contracts/json'
import { CALL_SEPARATOR } from '@bernard/contracts/pipeline/segment-call'
import type { CommandAnswer } from '@bernard/contracts/step/command-answer'
import { COMMAND_EXIT } from '@bernard/contracts/step/command-answer'
import { StepRequestJsonSchema } from '@bernard/contracts/step/step-request'
import { latestHandoff } from '@bernard/orchestrator/record/layout'
import { z } from 'zod'
import { messageOf } from '#cli/errors.ts'
import type { Forge } from '#cli/forges/forge.ts'
import { exec } from '#cli/processes/process.ts'
import { redactUserinfo } from '#cli/secrets.ts'
import type { Timing } from './green-checks.ts'

type CiRedHandoff = z.infer<typeof CiRedHandoffSchema>

const FAILURE_CLASSES = ['conflict', 'uncommitted', 'ci-red'] as const
type FailureClass = (typeof FAILURE_CLASSES)[number]

/** What `bernard merge` and `bernard ready-for-review` read of the step's request, and what they run with. */
export interface DeliveryOptions {
  /** The working copy, on the branch to deliver. */
  cwd: string
  /** The branch it merges and goes into, which the request names as `baseBranch` (ADR-0051, IDR steps-and-endings). */
  base: BranchName
  feature: FeatureName
  /** Absent for the feature's downstream. */
  ticket?: TicketId
  /** The plan's path, written on top of the feature pull request's description when the file exists. */
  plan: string
  /** The folder of the attempts of the step's ticket, or of the feature: where `describe`'s handoffs are. */
  recordDir: string
  /** The step's name in the graph: a call to a segment is `<call>--<step>`. */
  step: string
  forge: Forge
  /** Whether `bernard merge` waits for the checks of the pushed branch before it lands: `adapters.forge.waitForPushChecks`. */
  waitForPushChecks: boolean
  env?: Record<string, string | undefined>
  /** The lines a person reads in the step's log. */
  out: (line: string) => void
  /** The errors of git and of the forge, the userinfo of any URL redacted. */
  err: (line: string) => void
  timing?: Timing
}

/** How a command ends: its exit code and the `result.json` that goes with it (IDR steps-and-endings). */
export interface Concluded {
  code: number
  answer: CommandAnswer
}

class Stop extends Error {
  readonly concluded: Concluded
  constructor(concluded: Concluded) {
    super(`stop ${concluded.code}`)
    this.concluded = concluded
  }
}

type Failure = { class: FailureClass; error: string; handoff?: CiRedHandoff }

type Git = (...args: string[]) => Promise<{ code: number; stdout: string; stderr: string }>

export interface Tools {
  options: DeliveryOptions
  /** Ends the command as blocked (exit 75): the cause is outside the code. */
  blocked: (message: string) => never
  /** Ends the command as failed, routed by its class (exit 1). */
  failed: (failure: Failure) => never
  usage: (message: string) => never
  showStderr: (text: string) => void
  git: Git
}

function toolsOf(options: DeliveryOptions): Tools {
  const { cwd, env, err } = options
  // Typed where declared, so that the compiler knows nothing runs after a stop.
  const blocked: (message: string) => never = (message) => {
    err(`blocked: ${message}`)
    throw new Stop({ code: COMMAND_EXIT.blocked, answer: { error: message } })
  }
  const failed: (failure: Failure) => never = (failure) => {
    err(`${failure.class}: ${failure.error}`)
    throw new Stop({
      code: 1,
      answer: {
        failureClass: failure.class,
        error: failure.error,
        ...(failure.handoff && { handoff: failure.handoff }),
      },
    })
  }
  const usage: (message: string) => never = (message) => {
    err(`ERROR: ${message}`)
    throw new Stop({ code: 2, answer: { error: message } })
  }
  const showStderr = (text: string) => {
    if (text.trim()) {
      err(redactUserinfo(text.trim()))
    }
  }
  const git: Git = (...args) => exec('git', { args, cwd, ...(env && { env }) })
  return { options, blocked, failed, usage, showStderr, git }
}

/** Runs a delivery, and gives how it ended: it throws nothing a stop covers. */
export async function conclude(options: DeliveryOptions, drive: (tools: Tools) => Promise<void>): Promise<Concluded> {
  try {
    await drive(toolsOf(options))
    return { code: 0, answer: {} }
  } catch (error) {
    if (error instanceof Stop) {
      return error.concluded
    }
    throw error
  }
}

/** The options a command step's request gives, with the forge and the writers of the process. */
export function optionsOf(
  requestFile: string,
  rest: Pick<DeliveryOptions, 'cwd' | 'forge' | 'waitForPushChecks' | 'env' | 'out' | 'err'> & { features: string },
): DeliveryOptions {
  const request = parseJson(StepRequestJsonSchema, { text: readFileSync(requestFile, 'utf8'), file: requestFile })
  if (request.handoffDir === undefined) {
    throw new Error(`${requestFile} names no handoffDir`)
  }
  const { features, ...given } = rest
  return {
    ...given,
    base: request.baseBranch,
    feature: request.feature,
    ...(request.ticket !== undefined && { ticket: request.ticket }),
    plan: `${features}/${request.feature}/plan.md`,
    recordDir: dirname(resolve(rest.cwd, request.handoffDir)),
    step: request.step,
  }
}

const DescribeHandoffSchema = z.object(DESCRIBE_HANDOFF)
type DescribeHandoff = z.infer<typeof DescribeHandoffSchema>

/** The handoff of the latest attempt of the `describe` step of the segment call the step belongs to. */
export function readDescribeHandoff(tools: Tools): DescribeHandoff {
  const { recordDir, step } = tools.options
  const call = step.split(CALL_SEPARATOR)[0] ?? step
  const handoff = latestHandoff(existsSync(recordDir) ? readdirSync(recordDir) : [], { call, step: 'describe' })
  if (handoff === undefined) {
    return tools.usage(`${recordDir} holds no attempt of describe: run the step ${call}--describe first`)
  }
  const file = join(recordDir, handoff)
  if (!existsSync(file)) {
    return tools.usage(`${file} does not exist: the latest attempt of ${call}--describe wrote no handoff`)
  }
  try {
    return parseJson(DescribeHandoffSchema, { text: readFileSync(file, 'utf8'), file })
  } catch (error) {
    return tools.usage(messageOf(error))
  }
}
