import type { coreSlots } from './core/slots.ts'
import type { MaintenanceInput } from './maintenance-input.ts'
import type { Prompt } from './prompt/prompt.ts'
import type { SlotDeclaration, SlotsInput } from './prompt/slots.ts'
import type { Subagent } from './prompt/subagent.ts'
import type { CoderRunnerInput, LocalRunnerInput } from './runner-input.ts'
import type { AsanaTrackerInput, GithubTrackerInput, JiraTrackerInput } from './tracker-input.ts'

/**
 * `.factory/factory.config.ts`, as a project writes it: the project's setup. Its pipelines, segments and
 * handoffs live in `.factory/pipelines.ts` (`definePipelines`). Written out rather than inferred from the schema: the
 * published types keep the docs of a written type, and tsgo drops those of an inferred one. A test keeps it equal to
 * the schema's input.
 */
export interface FactoryConfigInput<OwnSlots extends SlotDeclaration = Record<never, never>> {
  /**
   * The harness the project runs, `claude-code`, `pi` or `copilot` (GitHub Copilot CLI). `bernard sync` writes its
   * files: `.claude/`, `.pi/` or `.github/`. A team with developers on both Claude Code and Copilot picks
   * `claude-code`: Copilot reads its files, and `.factory/factory.local.ts` sets it on one machine.
   */
  harness: 'claude-code' | 'pi' | 'copilot'
  /** The project, as the core's templates name it. */
  project: ProjectInput
  /** The folders the factory uses in the project's repo, from its root. */
  paths?: PathsInput | undefined
  /**
   * The names of the branches of a feature and of its tickets, as templates: a forge's push rule can refuse the
   * defaults. Change them between features: a run in flight keeps looking for the old names.
   */
  branches?: BranchesInput | undefined
  /** The model each agent tier runs on, per harness. An agent names its tier in its frontmatter. */
  models?: ModelsInput | undefined
  /** How the steps' Claude Code sessions run. Claude Code only. */
  claudeCode?: ClaudeCodeInput | undefined
  /** What the core's `maintenance` pipeline audits and reads. */
  maintenance?: MaintenanceInput | undefined
  /**
   * The pipeline `bernard run` uses without `--pipeline`. It must be one `.factory/pipelines.ts` declares. Default:
   * `default` without `.factory/pipelines.ts`, none otherwise: `bernard run` then needs `--pipeline`.
   */
  defaultPipeline?: string | undefined
  /** The adapters of the core's ports, and their settings (ADR-0004). */
  adapters: AdaptersInput
  /** Whole core items the overlay replaces. Each one must say why (ADR-0010). Prefer a slot when one fits. */
  overrides?: OverrideInput[] | undefined
  /**
   * The text the project puts in the prompts' slots, the core's (`coreSlots` of `@theodo/bernard/prompts`) and its
   * own (`ownSlots`): text, or a function of the prompt's context that returns it. A slot it leaves out keeps its
   * default; a slot declared `required()` must be filled. A key no slot has fails the load.
   */
  slots?: NoInfer<SlotsInput<typeof coreSlots & OwnSlots>> | undefined
  /**
   * The project's own slots, declared with `defineSlots`, for its own prompts to read and `slots` to fill. A name the
   * core's slots already take fails the load.
   */
  ownSlots?: OwnSlots | undefined
  /** The skills the project's developers call in their sessions, keyed by their kebab-case name. */
  skills?: Record<string, SkillInput> | undefined
}

/** A skill a developer calls in a session, by its name or as the model sees fit. */
interface SkillInput {
  /** What the skill does and when to call it, which the harness shows and the model reads to choose it. */
  description: string
  /** The skill's instructions: a prompt built with `definePrompt`, or plain text. */
  prompt: Prompt | string
  /**
   * The subagents the skill launches, built with `defineAgent`. Each is rendered with the skill. A subagent's `model`
   * tier must have a model on the harness, in `models`.
   */
  subagents?: Subagent[] | undefined
  /** The arguments the skill takes, as the harness hints them after its name: `<ticket> [--draft]`. */
  argumentHint?: string | undefined
  /** `true` keeps the model from calling the skill on its own: only a developer does. Default: `false`. */
  disableModelInvocation?: boolean | undefined
}

interface ProjectInput {
  /** The project's name, as `{{project.name}}` in templates. */
  name: string
  /**
   * Language of deliverables: feature documents, review findings, PR text. Core instructions stay in English. Default:
   * `English`.
   */
  language?: string | undefined
}

interface PathsInput {
  /**
   * The root folder of feature documents: its plan, its tickets, and each ticket's record.
   * Default: `docs/features`.
   */
  features?: string | undefined
  /** A folder for the steps' working files, git-ignored. Default: `tmp/factory`. */
  scratch?: string | undefined
}

interface BranchesInput {
  /**
   * The feature branch, which holds the feature's documents and records and from which its tickets start. It holds
   * `{feature}` once and ends with `{slug}`, the short name a step gives the feature: until then the branch is the
   * template cut at `{slug}`, its trailing `-`, `.`, `_` and `/` trimmed (`feat/372`). The template may not end with `/` before `{slug}`: the unnamed branch would be a folder of the
   * named one, which git cannot hold together. Default: `feat/{feature}-{slug}`.
   */
  feature?: string | undefined
  /**
   * The branch of a ticket. It holds `{feature}` once and ends with `{ticket}`. It must not match the feature's
   * branches: `feat/{feature}-{ticket}` and `feat/{feature}/{ticket}` are refused, `feat/{feature}.{ticket}` works.
   * Default: `ticket/{feature}-{ticket}`.
   */
  ticket?: string | undefined
}

/** The models of the tiers an agent or a step names (`model: 'fast' | 'balanced' | 'deep'`). */
export interface ModelsInput {
  /**
   * The models on Claude Code, and the effort of each tier. A tier it leaves out keeps its default model: `haiku`,
   * `sonnet`, `opus`.
   */
  claudeCode?: ClaudeCodeModels | undefined
  /** The models on Pi. A tier it leaves out fails the sync for an agent and the load for a step that names it. */
  pi?: TierModels | undefined
  /** The models on GitHub Copilot, as `copilot --model` names them. A tier it leaves out fails the sync for an agent and the load for a step that names it. */
  copilot?: TierModels | undefined
}

/** The models of Claude Code's tiers, and the reasoning effort the tiers run with. */
interface ClaudeCodeModels {
  /** The model of the agents of tier `fast`. */
  fast?: string | undefined
  /** The model of the agents of tier `balanced`. */
  balanced?: string | undefined
  /** The model of the agents of tier `deep`. */
  deep?: string | undefined
  /**
   * The reasoning effort (`low`, `medium`, `high`, `xhigh` or `max`) of each tier, for the steps and the agents of that
   * tier. A step's own `effort` wins. A tier it leaves out keeps Claude Code's own effort.
   */
  effort?:
    | {
        fast?: 'low' | 'medium' | 'high' | 'xhigh' | 'max'
        balanced?: 'low' | 'medium' | 'high' | 'xhigh' | 'max'
        deep?: 'low' | 'medium' | 'high' | 'xhigh' | 'max'
      }
    | undefined
}

interface ClaudeCodeInput {
  /**
   * What the sessions' auto mode classifier trusts besides the working directory and the repo's git remotes, one
   * entry per host, repo or bucket, in prose: `'Source control: github.example.com/acme'`. Default: none.
   */
  trusted?: string[] | undefined
}

/** A model per agent tier, as the harness names it. */
interface TierModels {
  /** The model of the agents of tier `fast`. */
  fast?: string
  /** The model of the agents of tier `balanced`. */
  balanced?: string
  /** The model of the agents of tier `deep`. */
  deep?: string
}

interface AdaptersInput {
  /**
   * The forge the pull requests open on and the checks run on: `bernard merge` and `bernard ready-for-review` drive them through it
   * (ADR-0027). `bernard init --forge` sets it.
   */
  forge: GithubForgeInput | GitlabForgeInput | AzureDevopsForgeInput
  /** Where the orchestrator runs the steps. `bernard run` needs one. */
  runner?: CoderRunnerInput | LocalRunnerInput | undefined
  /**
   * Where the records of the runs are stored: each feature's and ticket's `log.jsonl`, and the handoffs of its steps
   * (ADR-0063). Default: the `branch` adapter on `bernard/records`; `mongodb` stores them in a MongoDB database.
   */
  records?: BranchRecordsInput | MongodbRecordsInput | undefined
  /**
   * Where `bernard run` writes what the viewer shows of each run, and where a run's trace outlives its host.
   * Default: JSON lines in `runs/` of the scratch folder.
   */
  telemetry?: JsonlTelemetryInput | BranchTelemetryInput | undefined
  /**
   * The tracker the features and their tickets follow: `bernard run <key>` starts a feature
   * from one of its issues, and the issues move as the run goes on. Default: none.
   */
  tracker?: JiraTrackerInput | GithubTrackerInput | AsanaTrackerInput | undefined
}

/** What every forge takes. */
interface ForgeInput {
  /**
   * Whether `bernard merge` waits for the checks the project's CI runs on a pushed branch before it lands the branch.
   * `true` waits for them to be green, and blocks the step when none registers. `false` lands without reading the
   * CI at all: for a project whose CI runs on pull requests only, or that has none. `bernard ready-for-review` waits
   * for its pull request's checks either way. Default: `true`.
   */
  waitForPushChecks?: boolean | undefined
}

/** GitHub, with `gh`, signed in as the developer: `gh auth login`, or `GH_TOKEN`. */
interface GithubForgeInput extends ForgeInput {
  type: 'github'
}

/** GitLab, its merge requests and pipelines, with `glab`, signed in as the developer: `glab auth login`. */
interface GitlabForgeInput extends ForgeInput {
  type: 'gitlab'
  /** The GitLab instance, such as a self-managed `gitlab.example.com`, given to `glab` as `GITLAB_HOST`. Default: `gitlab.com`. */
  host?: string | undefined
}

/** Azure DevOps Repos, its pull requests and build policies, with `az` and its `azure-devops` extension, signed in. */
interface AzureDevopsForgeInput extends ForgeInput {
  type: 'azure-devops'
}

/** The records on a branch of the project's remote, apart from the code's: no pull request targets it and nothing merges it. */
interface BranchRecordsInput {
  type: 'branch'
  /**
   * The branch that holds the records, created as an orphan branch on the first record. It is never checked out in a
   * working copy. A base branch of a pipeline and a branch under the first path segment of a `branches` template (`feat`, `ticket`
   * by default) are refused: they hold code.
   * Default: `bernard/records`.
   */
  branch?: string | undefined
}

/**
 * The records in a MongoDB database, in the collections `records` and `record_files`. The database must be a replica
 * set, as every Atlas cluster is: a standalone mongod is refused on first use. The connection string is never set
 * here: `bernard` reads it from `BERNARD_RECORDS_MONGODB_URI` in the environment, and keeps it out of every record.
 */
interface MongodbRecordsInput {
  type: 'mongodb'
  /** The database that holds the collections. */
  database: string
}

/** The default telemetry: each run in its own folder of `dir`, its trace and logs as JSON lines. */
interface JsonlTelemetryInput {
  type: 'jsonl'
  /** The folder of the runs, from the project's root. Git-ignore it. Default: `runs/` in `paths.scratch`, which is. */
  dir?: string | undefined
}

/**
 * JSON lines, as `jsonl` does, and at the end of each run its archive on a branch of the project's remote, so that
 * the trace outlives the workspace the run was hosted in. Session and attempt logs are never archived.
 */
interface BranchTelemetryInput {
  type: 'branch'
  /**
   * The branch that holds the archived runs, one folder per run, created as an orphan branch on the first archive. It
   * is never checked out in a working copy. It cannot be the records branch, a base branch of a pipeline, or a
   * branch under the first path segment of a `branches` template (`feat`, `ticket` by default): they hold other things. Default: `bernard/runs`.
   */
  branch?: string | undefined
  /** The folder of the runs, from the project's root, which `bernard view` copies while a run goes on. Default: `runs/` in `paths.scratch`. */
  dir?: string | undefined
}

/** A core item the overlay replaces with its own, of the same name. */
interface OverrideInput {
  /** What the overlay replaces: a `skill`, an `agent` or a `fragment`. */
  kind: 'skill' | 'agent' | 'fragment'
  /** The name of the core item, which the overlay's item carries too. */
  name: string
  /** Why the project replaces the core item. */
  reason: string
}

/** Typed helper for `.factory/factory.config.ts`. */
export function defineConfig<OwnSlots extends SlotDeclaration = Record<never, never>>(
  config: FactoryConfigInput<OwnSlots>,
): FactoryConfigInput<OwnSlots> {
  return config
}
