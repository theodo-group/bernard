import type { z } from 'zod'
import type {
  AgentStepInput,
  CallStepInput,
  CommandStepInput,
  GateStepInput,
  InteractiveStepInput,
  ParallelStepInput,
  SegmentAgentStepInput,
} from '#contracts/step/step-input.ts'

/** A pipeline of `.factory/pipelines.ts`. Written out for its docs, like `FactoryConfigInput`. */
interface PipelineInput {
  /**
   * Whether `bernard run` needs a feature from the caller. `required`: the caller names the feature, and with a
   * terminal `bernard run` asks for it when left out. `generated`: a feature left out is named
   * `<pipeline>-<YYYY-MM-DD>`, on the UTC date, then `-2`, `-3`… when that name already has records; a given feature
   * is used as is. Default: `required`.
   */
  feature?: 'required' | 'generated' | undefined
  /** The branch the pipeline's feature branches start from and merge into (ADR-0022). Default: `main`. */
  baseBranch?: string | undefined
  /**
   * The graph of steps before the delivery: the same graph as a delivery's, whose steps run once for the feature, from
   * `start` to `tickets`, or to the ending of the feature. Default: `tickets` alone, which cuts the feature from the
   * documents already in its folder, and from its tracker issue when the run started from one.
   *
   * Besides the steps of a delivery graph, a step may be `interactive`. The graph ends at `DELIVER`, which hands the
   * feature to tracking, then to the delivery of its tickets, or at `DONE`, which ends the feature: no ticket, no
   * tracking, no `downstream`. Only the `tickets` step goes to `DELIVER`. `DONE` follows one of the three core endings,
   * as in the downstream: a call to the segment `merge` or `ready-for-review`, or an agent step named `report`,
   * by its `onPass`, its `onExhausted` or a call's exit. `BLOCK` parks the feature as `onExhausted` does in a delivery
   * graph.
   *
   * A graph has a step named `tickets` if and only if it delivers: an upstream without one must reach `DONE`, such as
   * an analysis that audits, waits at a gate, then runs `report`. One with it may also reach `DONE` elsewhere, as a
   * scope check with nothing to do. The `tickets` step writes the feature's tickets. It is an agent step, whose
   * `prompt` and `model` the run cuts the tickets with: it hands off nothing but `tickets`. It may instead run a
   * `command` or a `script`, whose `result.json` handoff carries the `tickets`. It is a step of this graph: not a gate, not
   * interactive, not a segment call, not a parallel step, not a lane. Its `onFail` may route the failure class
   * `invalid-tickets`, when the delivery cannot schedule its tickets. It may write no ticket, with an empty list, when
   * the `downstream` ends on `report`. Step ids are one namespace across upstream and delivery.
   */
  upstream?: UpstreamInput | undefined
  /**
   * The graph of steps after the delivery: written like a delivery graph, with a `start` and routed steps. It runs once
   * on the feature's branch, when every ticket is `DONE`, and always targets the pipeline's `baseBranch`. Unlike a ticket
   * graph, it ends on any of the three core endings, a call to the segment `merge` or `ready-for-review` or an agent
   * step named `report`, and `DONE` follows it directly. Default: `ready-for-review`, which opens the feature's
   * pull request and makes it ready for the team. Step ids are one namespace across upstream, downstream and the
   * delivery graphs.
   */
  downstream?: DownstreamInput | undefined
  /**
   * What happens when an agent step logs decisions, the choices it took that the request and the documents did not
   * settle (ADR-0081): `block` waits until a human keeps them all, and the step goes on without running again, or
   * changes one, and the step runs again with the answers; `decide-and-log` records them as taken alone and goes on.
   * Default: `block`.
   */
  decisions?: 'block' | 'decide-and-log' | undefined
  /**
   * The paths a step may write, keyed by the step's id, e.g. `{ implement: { write: ['src/**'] } }` (IDR write-scope). A step
   * of a segment call has the id `<call>--<step>`, e.g. `review--code-review`. An unknown id is refused. A step without
   * a scope may write anywhere. A change outside its scope is restored, and fails the step.
   */
  scopes?: Record<string, StepScopeInput> | undefined
  /**
   * How many times a crashed step is run again before it parks. A `tickets` step whose tickets the delivery cannot
   * schedule, such as a ticket that names an undeclared graph, or none while there are several, is run again on its own
   * under the same budget, with the reason. Default: `2`.
   */
  maxCrashes?: number | undefined
  /**
   * How long a step's session may write nothing, as `'90s'`, `'20m'` or `'1h'`, before the run stops it: the step
   * crashes, and runs again under `maxCrashes`. Only the time the machine running the run is awake counts. Default:
   * `'15m'`.
   */
  maxSilence?: string | undefined
  /** How long a command step may run when it sets no `timeout`, as `'90s'`, `'2m'` or `'1h'`. Default: `'10m'`. */
  commandTimeout?: string | undefined
  /** The graphs of steps a ticket goes through, up to the ending that `DONE` follows (IDR pipeline-graph, IDR steps-and-endings). Default: the core's graph, which ends on `merge`. */
  delivery?: DeliveryInput | undefined
}

/** The paths a step may write. */
interface StepScopeInput {
  /** Globs of the paths, from the repo's root. At least one. */
  write: string[]
}

/** The graph of steps before the delivery: its steps, and where each one's results go. */
interface UpstreamInput {
  /** What the graph is for, in a sentence or more. */
  description?: string | undefined
  /** The step the feature starts at. It cannot be a gate. */
  start: string
  /**
   * The steps, by name in kebab-case: agent steps, interactive steps, steps that run a command, gates,
   * segment calls, and parallel steps. One named `tickets` goes to `DELIVER`; without it, a step reaches `DONE`.
   * Setting `upstream` replaces the whole default graph, so write every step.
   */
  steps: Record<
    string,
    AgentStepInput | InteractiveStepInput | CommandStepInput | GateStepInput | CallStepInput | ParallelStepInput
  >
  /** The failures a step may have before it follows its `onExhausted`, unless it sets its own. Default: `2`. */
  maxFailures?: number | undefined
}

/** The graph of steps after the delivery: its steps, and where each one's results go. */
interface DownstreamInput {
  /** What the graph is for, in a sentence or more. */
  description?: string | undefined
  /** The step the feature's downstream starts at. It cannot be a gate. */
  start: string
  /**
   * The steps, by name in kebab-case: agent steps, steps that run a command, gates, segment calls, and
   * parallel steps. Setting `downstream` replaces the whole default graph, so write every step.
   */
  steps: Record<string, AgentStepInput | CommandStepInput | GateStepInput | CallStepInput | ParallelStepInput>
  /** The failures a step may have before it follows its `onExhausted`, unless it sets its own. Default: `2`. */
  maxFailures?: number | undefined
}

/** The ticket graphs of a pipeline. */
interface DeliveryInput {
  /**
   * Where a ticket's pull request goes (ADR-0051). `per-feature` targets the feature's branch, which has its own pull
   * request to the base branch. `per-ticket` cuts an unstacked ticket from the base branch and targets it, so the pull
   * request holds the ticket's code only; the records are on `bernard/records`, so no code branch holds them. A ticket
   * whose graph ends on `merge` lands on the base branch, so a `per-ticket` pipeline declares its `graphs`: the core's
   * graph would land each ticket with no human review. Default: `per-feature`.
   */
  pullRequests?: 'per-feature' | 'per-ticket' | undefined
  /**
   * The graphs, by name in kebab-case. Setting it replaces the core's graph, named `ticket`. With several graphs,
   * every ticket names the one it goes through in its `graph` (IDR pipeline-graph). `DONE` follows a call to the segment `merge`,
   * or an agent step named `report`, all of one ending: `ready-for-review`, a gate before `DONE`, or any other step, is
   * refused. A graph that ends on `merge` lands its tickets; to merge after a human, write `ready-for-review`, a gate,
   * then `merge`, and to leave the pull request to the team, `ready-for-review` then `report`. Step ids are one
   * namespace with the downstream's: call `ready-for-review` under another name, such as `publish`, when the downstream
   * calls it too (IDR steps-and-endings).
   */
  graphs?: Record<string, GraphInput> | undefined
}

/** A ticket's graph: its steps, and where each one's results go. */
interface GraphInput {
  /**
   * What the graph is for, in a sentence or more. The `tickets` step reads it, in its request, to route each ticket to
   * a graph. Required when the pipeline declares several graphs.
   */
  description?: string | undefined
  /** The step a ticket starts at. It cannot be a gate. Default: `implement`. */
  start?: string | undefined
  /**
   * The steps, by name in kebab-case: agent steps, steps that run a command, gates, segment calls, and parallel steps. Setting it replaces the whole default graph,
   * so write every step.
   */
  steps?:
    | Record<string, AgentStepInput | CommandStepInput | GateStepInput | CallStepInput | ParallelStepInput>
    | undefined
  /** The failures a step may have before it follows its `onExhausted`, unless it sets its own. Default: `2`. */
  maxFailures?: number | undefined
}

/**
 * A sub-graph that ticket graphs call, from any pipeline. It leaves by its exits, never by `DONE`. The core's segments
 * `merge` and `ready-for-review` are its endings; a segment declared with one of their names replaces it, and a
 * pipeline's graphs call it by that name. To change one of their steps and keep the rest, spread `MERGE_SEGMENT` or
 * `READY_FOR_REVIEW_SEGMENT` of `@theodo/bernard/config`.
 */
export interface SegmentInput {
  /** The step a call enters at. It cannot be a gate. */
  start: string
  /** The names of the ways out, in kebab-case, each distinct from the segment's steps. At least one. */
  exits: string[]
  /**
   * The steps, as in a graph: agent steps, steps that run a command, and gates. An edge targets a step of the segment or one of its
   * exits; `BLOCK` stays an `onExhausted` target. A step without `maxFailures` uses the calling graph's.
   */
  steps: Record<string, SegmentAgentStepInput | CommandStepInput | GateStepInput>
}

/**
 * `.factory/pipelines.ts`, as a project writes it: the graphs a feature goes through and what their steps hand off to
 * each other. bernard reads the file beside `factory.config.ts`, which cannot set `pipelines`, `segments` or `handoffs`.
 * Without the file, the core's pipeline applies, named `default`.
 */
export interface PipelinesInput {
  /**
   * The named pipelines, by name in kebab-case, each with the steps a feature goes through, their gates and their
   * routes (IDR pipeline-graph). At least one. `bernard run --pipeline <name>` picks one; `bernard pipeline` draws them.
   */
  pipelines: Record<string, PipelineInput>
  /**
   * The segments, by name in kebab-case: sub-graphs that the ticket graphs of every pipeline call, so a chain of
   * steps is written once (ADR-0043, ADR-0045). Default: none.
   */
  segments?: Record<string, SegmentInput> | undefined
  /**
   * Named handoffs (IDR handoffs-and-review): a step answers with the one of its name, or the one it names in its
   * `handoff`, whatever prompt it runs. An entry with the name of a core handoff (`implement`, `validate`,
   * `code-review`, `apply-review`, `optimise`, `describe`, `prepare`, `ci-fix`, `report`) adds fields to it; any other
   * is a handoff of its own. Each field is a schema built with the `z` of `@theodo/bernard/config`. An entry no step
   * answers with is refused.
   */
  handoffs?: Record<string, Record<string, z.ZodType>> | undefined
}

/** Typed helper for `.factory/pipelines.ts`. */
export function definePipelines(pipelines: PipelinesInput): PipelinesInput {
  return pipelines
}
