import type { z } from 'zod'
import type { Prompt } from '#contracts/prompt/prompt.ts'
import type { Subagent } from '#contracts/prompt/subagent.ts'

interface ShellCommandInput {
  /** The shell command, run with `bash -c` from the working copy's root. */
  command: string
}

interface ShellScriptInput {
  /** A file of `.factory/scripts/`, run by its shebang. It must be executable. */
  script: string
}

/**
 * A step of a ticket's graph that calls a segment. An edge of the graph to the call enters the segment at its
 * `start`. Each call has its own copy of the segment's steps, with their own failure budgets.
 */
export interface CallStepInput {
  /** The segment to call. */
  segment: string
  /**
   * The params of the call: each goes to the prompt of the segment's steps that list it in their `takes`, for this
   * call only. One that no step takes, or that the prompt does not know, is ignored.
   *
   * @example
   * merge: { segment: 'merge', params: { optimise: true }, exits: { merged: 'DONE' } }
   */
  params?: Record<string, z.core.util.JSONType> | undefined
  /** Where each exit of the segment goes: a step of this graph, `DONE`, or `BLOCK` (only for an `onExhausted` edge). */
  exits: Record<string, string>
}

/**
 * A step of a ticket's graph that runs its `parallel` lanes at once in the ticket's working copy, then joins them: it
 * passes once every lane passed, and routes `onFail` once the others have run to their end when a lane failed. A lane
 * is a step of the graph that takes no route of its own (no `onPass`, `onFail`, `onExhausted`, `maxFailures`, or
 * `onChanges` for a gate), belongs to this parallel step alone, and is reached by no other step nor by `start`. The
 * write scopes of the lanes must not overlap.
 */
export interface ParallelStepInput {
  /** The lanes: at least two steps of this graph, which may be agent steps, commands, gates or segment calls. */
  parallel: string[]
  /** The next step once every lane passed, or `DONE`. */
  onPass: string
  /**
   * Where a failed lane goes, once the others ended: a step, or a map from lane to step, where `default` catches the
   * lanes it does not name. The first failed lane in `parallel`'s order picks the route. Default: the parallel step
   * itself.
   */
  onFail?: string | Record<string, string> | undefined
  /** Where the ticket goes once the parallel step has no failures left: a step, `DONE`, or `BLOCK`. Default: `BLOCK`. */
  onExhausted?: string | undefined
  /** The failures the parallel step may have before it follows its `onExhausted`. Default: the graph's `maxFailures`. */
  maxFailures?: number | undefined
}

/**
 * A step of a graph that runs an agent session on a prompt, as `agent` writes it:
 * `agent(implement(), { onPass: 'validate', model: 'deep' })`.
 */
export interface AgentStepInput {
  /**
   * The instructions of the step's session: a prompt built with `definePrompt`, such as a core one of
   * `@theodo/bernard/prompts`, or plain text.
   */
  prompt: Prompt | string
  /**
   * The subagents the step's session may launch, built with `defineAgent`, such as `coreReviewers` of
   * `@theodo/bernard/prompts`. Unlike a skill's, their `model` tiers are not checked when the config loads: on
   * GitHub Copilot, a step's subagent runs on the harness's default model, whatever its tier.
   */
  subagents?: Subagent[] | undefined
  /** The next step once the step passes, or `DONE`. Required, except for a lane of a parallel step, which takes none. */
  onPass?: string | undefined
  /**
   * Where a failed result goes: a step, or a map from failure class to step, where `default` catches the classes it
   * does not name. Default: the step itself. A lane takes none.
   */
  onFail?: string | Record<string, string> | undefined
  /** Where the ticket goes once the step has no failures left: a step, `DONE`, or `BLOCK`. Default: `BLOCK`. A lane takes none. */
  onExhausted?: string | undefined
  /** The failures the step may have before it follows its `onExhausted`. Default: the graph's `maxFailures`. A lane takes none. */
  maxFailures?: number | undefined
  /**
   * The model tier of the step's session: `fast`, `balanced` or `deep`, mapped to a model by the harness (`models` of
   * the config). Default: the harness's own default model. On Pi or Copilot, a tier that `models` does not map fails
   * when the config loads.
   */
  model?: 'fast' | 'balanced' | 'deep' | undefined
  /**
   * The reasoning effort of the step's session: `low`, `medium`, `high`, `xhigh` or `max`. Default: the effort of the
   * step's model tier (`models.claudeCode.effort` of the config), else Claude Code's own. Claude Code
   * only: on Pi or Copilot, it fails when the config loads.
   */
  effort?: 'low' | 'medium' | 'high' | 'xhigh' | 'max' | undefined
  /**
   * The handoff the step's session answers with, whatever prompt it runs: one of the core's (`implement`, `validate`,
   * `code-review`, `apply-review`, `optimise`, `describe`, `prepare`, `ci-fix`, `report`) or one of `handoffs` of this
   * file. Default: the handoff with the step's name, or `{ summary }` when there is none. A segment's step keeps its name in every call's copy.
   */
  handoff?: string | undefined
}

/** An agent step of a segment: an agent step that may also take params of the segment's call. */
export interface SegmentAgentStepInput extends AgentStepInput {
  /** The params of the segment's call that the step passes to its prompt, by name. Default: none. */
  takes?: string[] | undefined
}

/**
 * A step of a ticket's graph that runs a shell command in the ticket's working copy, with no model, under the step's
 * write scope. Set exactly one of `command` and `script`. The exit code gives the result: `0` passes, `75` blocks,
 * `126`, `127`, a signal or the timeout crash the step, anything else fails it. The command finds `BERNARD_REQUEST`, the
 * path of the request as JSON, and `BERNARD_HANDOFF_DIR`; a `result.json` there may give the failure class and the handoff.
 */
interface CommandStepBase {
  /** How long the command may run, as `'90s'`, `'2m'` or `'1h'`. Default: the pipeline's `commandTimeout`. */
  timeout?: string | undefined
  /** The next step once the command passes, or `DONE`. Required, except for a lane of a parallel step, which takes none. */
  onPass?: string | undefined
  /**
   * Where a failed result goes: a step, or a map from failure class to step, where `default` catches the classes it
   * does not name. Default: the step itself. A lane takes none.
   */
  onFail?: string | Record<string, string> | undefined
  /** Where the ticket goes once the step has no failures left: a step, `DONE`, or `BLOCK`. Default: `BLOCK`. A lane takes none. */
  onExhausted?: string | undefined
  /** The failures the step may have before it follows its `onExhausted`. Default: the graph's `maxFailures`. A lane takes none. */
  maxFailures?: number | undefined
}

interface CommandInput extends CommandStepBase, ShellCommandInput {}

interface ScriptInput extends CommandStepBase, ShellScriptInput {}

export type CommandStepInput = CommandInput | ScriptInput

/**
 * A step of a ticket's graph where the team reviews the pull request. It runs no agent. `DONE` cannot follow
 * a gate: to merge once the team approves, write `ready-for-review`, the gate, then `merge` (IDR steps-and-endings).
 */
export interface GateStepInput {
  /** Makes the step a gate. */
  gate: true
  /** The next step once the team approves or merges the pull request, or `DONE`. */
  onPass: string
  /** The step that receives the reviewer's change requests. Without it, the team acts on its review itself. */
  onChanges?: string | undefined
  /** `block` waits for the team; `decide-and-log` approves and logs the decision. Default: `block`. */
  policy?: 'block' | 'decide-and-log' | undefined
}

/**
 * An upstream step where a human works in their own harness (IDR failures-and-human-events), as `interactive` writes it: the feature waits
 * for them, until `bernard run --upstream-done`, then goes on by `onPass`. `bernard sync` renders its prompt as the
 * skill the human runs, under the step's name, which the model never calls on its own. It has no approval of its own: a
 * gate after it is where the team reviews its output. It takes no `model`, `effort` or `handoff`.
 */
export interface InteractiveStepInput {
  /** Makes the step interactive. */
  interactive: true
  /** The instructions of the skill the human runs: a prompt built with `definePrompt`, or plain text. */
  prompt: Prompt | string
  /** What the skill does, which the harness shows in its list of skills. */
  description: string
  /** The subagents the skill launches, built with `defineAgent`. Each is rendered with it. */
  subagents?: Subagent[] | undefined
  /** The arguments the skill takes, as the harness hints them after its name: `<ticket> [--draft]`. */
  argumentHint?: string | undefined
  /** The next step once the human is done. Required. */
  onPass?: string | undefined
  /** Where a failed result goes. An interactive step does not fail, so this route never fires. */
  onFail?: string | Record<string, string> | undefined
  /** Where the feature goes once the step has no failures left. An interactive step does not fail, so this route never fires. */
  onExhausted?: string | undefined
  /** The failures the step may have before it follows its `onExhausted`. It never fires. */
  maxFailures?: number | undefined
  /** Refused: the step runs in the human's own harness. */
  model?: 'fast' | 'balanced' | 'deep' | undefined
  /** Refused: the step runs in the human's own harness. */
  effort?: 'low' | 'medium' | 'high' | 'xhigh' | 'max' | undefined
  /** Refused: the step hands off nothing to check. */
  handoff?: string | undefined
}

/** The options of an agent step: everything but its prompt. */
export type AgentOptions = Omit<AgentStepInput, 'prompt'>

/**
 * An agent step: a session on `prompt`, with its routes, its model tier, its effort, its handoff and its subagents.
 *
 * @example
 * implement: agent(implement(), { onPass: 'validate', model: 'deep' })
 */
export function agent(prompt: Prompt | string, options?: AgentOptions): AgentStepInput
export function agent(prompt: Prompt | string, options: Omit<SegmentAgentStepInput, 'prompt'>): SegmentAgentStepInput
export function agent(
  prompt: Prompt | string,
  options: Omit<SegmentAgentStepInput, 'prompt'> = {},
): SegmentAgentStepInput {
  return { prompt, ...options }
}

/** The options of an interactive step: everything but its prompt. */
export type InteractiveOptions = Omit<InteractiveStepInput, 'interactive' | 'prompt'>

/**
 * An interactive step: the skill a human runs in their own harness, with its description and its route. Two pipelines
 * may share one step, or give two steps of the same name the same prompt and options: `bernard sync` renders it once.
 *
 * @example
 * plan: interactive(plan(), { description: 'Plan a feature with the developer.', onPass: 'tickets' })
 */
export function interactive(prompt: Prompt | string, options: InteractiveOptions): InteractiveStepInput {
  return { interactive: true, prompt, ...options }
}
