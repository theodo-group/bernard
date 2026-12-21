import { z } from 'zod'
import { handoffProblems } from './answer.ts'
import { branchesIssues } from './branch-checks.ts'
import { BranchTemplatesSchema } from './branch-naming.ts'
import { handoffIssues, type Issue, recordsIssues, runsIssues, structureIssues } from './config-checks.ts'
import { defineConfig, type FactoryConfigInput } from './config-input.ts'
import { corePipelines, declaredPipelines, withCoreSegments } from './core-pipelines.ts'
import { MERGE_SEGMENT, READY_FOR_REVIEW_SEGMENT, SYNC_SEGMENT } from './default-segments.ts'
import { HarnessName } from './harness.ts'
import { KebabCase } from './ids.ts'
import { defineLocalConfig, LOCAL_CONFIG_KEYS, type LocalConfigInput } from './local-config.ts'
import { MaintenanceSchema } from './maintenance.ts'
import { OverridesSchema } from './override.ts'
import {
  DEFAULT_PIPELINE_NAME,
  type Pipeline,
  type PipelineDefinition,
  PipelinesSchema,
  withSegments,
} from './pipeline.ts'
import { definePipelines, type PipelinesInput } from './pipeline-input.ts'
import { listed } from './problem.ts'
import { SegmentsSchema } from './segment.ts'
import { Effort, ModelTier } from './step.ts'
import { tierIssues } from './tier-checks.ts'
import { TRACKER_EVENTS } from './tracker.ts'

/** The Zod a project declares its handoffs with: the core's own (ADR-0011). */
export { z }

const DEFAULT_RECORDS_BRANCH = 'bernard/records'
export const DEFAULT_RUNS_BRANCH = 'bernard/runs'

// Warning: re-exported for `@theodo/bernard/config`, the module projects import (tsdown.config.ts).
export type { FactoryConfigInput, LocalConfigInput, PipelinesInput }
export {
  defineConfig,
  defineLocalConfig,
  definePipelines,
  HarnessName,
  LOCAL_CONFIG_KEYS,
  MERGE_SEGMENT,
  ModelTier,
  READY_FOR_REVIEW_SEGMENT,
  SYNC_SEGMENT,
}

export const SupervisorKind = z.enum(['none', 'tmux'])
export type SupervisorKind = z.infer<typeof SupervisorKind>

const FORGE_FIELDS = { waitForPushChecks: z.boolean().default(true) }

const ConfigObjectSchema = z.strictObject({
  harness: HarnessName,
  project: z.strictObject({
    name: z.string().min(1),
    language: z.string().min(1).default('English'),
  }),
  paths: z
    .strictObject({
      features: z.string().min(1).default('docs/features'),
      scratch: z.string().min(1).default('tmp/factory'),
    })
    .prefault({}),
  branches: BranchTemplatesSchema,
  models: z
    .strictObject({
      claudeCode: z
        .strictObject({
          fast: z.string().min(1).optional(),
          balanced: z.string().min(1).optional(),
          deep: z.string().min(1).optional(),
          effort: z.partialRecord(ModelTier, Effort).optional(),
        })
        .optional(),
      pi: z.partialRecord(ModelTier, z.string().min(1)).optional(),
      copilot: z.partialRecord(ModelTier, z.string().min(1)).optional(),
    })
    .prefault({}),
  claudeCode: z
    .strictObject({
      trusted: z.array(z.string().min(1)).default([]),
    })
    .prefault({}),
  maintenance: MaintenanceSchema,
  segments: SegmentsSchema,
  pipelines: PipelinesSchema.optional(),
  defaultPipeline: KebabCase.optional(),
  adapters: z.strictObject({
    forge: z.discriminatedUnion('type', [
      z.strictObject({ type: z.literal('github'), ...FORGE_FIELDS }),
      z.strictObject({ type: z.literal('gitlab'), host: z.string().min(1).default('gitlab.com'), ...FORGE_FIELDS }),
      z.strictObject({ type: z.literal('azure-devops'), ...FORGE_FIELDS }),
    ]),
    runner: z
      .discriminatedUnion('type', [
        z.strictObject({
          type: z.literal('coder'),
          template: z.string().min(1),
          repo: z.string().min(1),
          dockerfile: z.string().min(1).optional(),
          local: z.boolean().default(false),
          supervisor: SupervisorKind.default('none'),
        }),
        z.strictObject({
          type: z.literal('local'),
          worktree: z
            .strictObject({
              copy: z.array(z.string().min(1)).default([]),
              setup: z.string().min(1).optional(),
            })
            .prefault({}),
          supervisor: SupervisorKind.default('none'),
        }),
      ])
      .optional(),
    records: z
      .discriminatedUnion('type', [
        z.strictObject({
          type: z.literal('branch'),
          branch: z.string().min(1).default(DEFAULT_RECORDS_BRANCH),
        }),
        z.strictObject({
          type: z.literal('mongodb'),
          database: z.string().min(1),
        }),
      ])
      .prefault({ type: 'branch' }),
    telemetry: z
      .discriminatedUnion('type', [
        z.strictObject({
          type: z.literal('jsonl'),
          dir: z.string().min(1).optional(),
        }),
        z.strictObject({
          type: z.literal('branch'),
          branch: z.string().min(1).default(DEFAULT_RUNS_BRANCH),
          dir: z.string().min(1).optional(),
        }),
      ])
      .prefault({ type: 'jsonl' }),
    tracker: z
      .discriminatedUnion('type', [
        z.strictObject({
          type: z.literal('jira'),
          statuses: z.partialRecord(z.enum(TRACKER_EVENTS), z.string().min(1)),
          create: z
            .strictObject({ issueType: z.string().min(1), linkType: z.string().min(1).default('Blocks') })
            .optional(),
        }),
        z.strictObject({
          type: z.literal('github'),
          statuses: z.partialRecord(
            z.enum(TRACKER_EVENTS),
            z.record(z.string().min(1), z.string().min(1)).refine((fields) => Object.keys(fields).length > 0, {
              error: 'at least one field: leave the event out to move nothing',
            }),
          ),
          create: z.strictObject({ issueType: z.string().min(1) }).optional(),
        }),
        z.strictObject({
          type: z.literal('asana'),
          statuses: z.partialRecord(
            z.enum(TRACKER_EVENTS),
            z
              .strictObject({
                section: z.string().min(1).optional(),
                fields: z
                  .record(z.string().min(1), z.string().min(1))
                  .refine((fields) => Object.keys(fields).length > 0, {
                    error: 'at least one field: leave `fields` out to set none',
                  })
                  .optional(),
                completed: z.boolean().optional(),
              })
              .refine(
                ({ section, fields, completed }) =>
                  section !== undefined || fields !== undefined || completed !== undefined,
                { error: 'a section, fields or completed: leave the event out to move nothing' },
              ),
          ),
          create: z
            .strictObject({
              tags: z.array(z.string().min(1)).min(1).optional(),
              assignee: z.string().min(1).optional(),
            })
            .optional(),
        }),
      ])
      .optional(),
  }),
  handoffs: z
    .record(
      z.string().min(1),
      z.record(
        z.string().min(1),
        z.custom<z.ZodType>((value) => value instanceof z.ZodType, {
          error: 'a Zod schema, built with the z of @theodo/bernard/config',
        }),
      ),
    )
    .default({})
    .superRefine((handoffs, ctx) => {
      for (const problem of handoffProblems(handoffs)) {
        ctx.addIssue({ code: 'custom', ...problem })
      }
    }),
  overrides: OverridesSchema,
})

type ConfigToCheck = z.output<typeof ConfigObjectSchema> & { teamHarness: HarnessName }

function checkConfig(config: ConfigToCheck, ctx: z.RefinementCtx): void {
  const issue: Issue = (message, path) => ctx.addIssue({ code: 'custom', message, path })
  structureIssues(config, issue)
  tierIssues(config, issue)
  handoffIssues(config, issue)
  branchesIssues(config, issue)
  recordsIssues(config, issue)
  runsIssues(config, issue)
  const declared = Object.keys(declaredPipelines(config.pipelines))
  if (config.defaultPipeline !== undefined && !declared.includes(config.defaultPipeline)) {
    issue(`"${config.defaultPipeline}" is not a declared pipeline: ${listed('declared pipelines', declared)}`, [
      'defaultPipeline',
    ])
  }
}

/**
 * The globs of the files each harness renders, `.claude/**` for Claude Code: what the `optimise` pipeline lets its
 * session write besides `.factory/**`, and what the `maintenance` pipeline keeps its tickets out of. Each harness
 * target declares its own.
 */
export type RenderedFolders = Record<HarnessName, string[]>

/**
 * `.factory/factory.config.ts`, with the `pipelines`, `segments` and `handoffs` of `.factory/pipelines.ts`: what a
 * project sets on top of the core (ADR-0010). It parses `FactoryConfigInput` and `PipelinesInput`. Each pipeline is
 * checked on its own, against the segments global to the file (ADR-0045). A config that declares no `pipelines` gets
 * the core's, named `default` and the default one. The core's segments and pipelines (`optimise`
 * and `maintenance`) are merged into every config, scoped by the `renderedFolders` of the team's harness:
 * `teamHarness`, when a local config runs another one, else the config's `harness`.
 */
export const factoryConfigSchema = (renderedFolders: RenderedFolders, teamHarness?: HarnessName) =>
  ConfigObjectSchema.superRefine((config, ctx) =>
    checkConfig({ ...config, teamHarness: teamHarness ?? config.harness }, ctx),
  ).transform((config) => {
    const rendered = teamHarness ?? config.harness
    const declared = declaredPipelines(config.pipelines)
    const defaultDefinition = declared[config.defaultPipeline ?? DEFAULT_PIPELINE_NAME] ?? Object.values(declared)[0]
    return {
      ...config,
      teamHarness: rendered,
      segments: withCoreSegments(config.segments),
      pipelines: {
        ...declared,
        ...corePipelines(config.paths.features, {
          baseBranch: defaultDefinition?.baseBranch ?? 'main',
          renderedFolders: renderedFolders[rendered],
        }),
      },
      defaultPipeline:
        config.pipelines === undefined ? (config.defaultPipeline ?? DEFAULT_PIPELINE_NAME) : config.defaultPipeline,
    }
  })

export type FactoryConfig = z.output<ReturnType<typeof factoryConfigSchema>>

/**
 * The pipeline a run goes through: the one `name` gives, else the config's `defaultPipeline`, with the config's
 * segments. Neither names one, or the name is not declared: an error that lists the declared pipelines.
 */
export function resolvePipeline(
  config: Pick<FactoryConfig, 'pipelines' | 'defaultPipeline' | 'segments'>,
  name?: string,
): { name: string; pipeline: Pipeline } | { error: string } {
  const declared = Object.keys(config.pipelines)
  const chosen = name ?? config.defaultPipeline
  if (chosen === undefined) {
    return {
      error: `no pipeline is chosen: pass --pipeline <name> or set defaultPipeline; ${listed('declared pipelines', declared)}`,
    }
  }
  const definition: PipelineDefinition | undefined = Object.hasOwn(config.pipelines, chosen)
    ? config.pipelines[chosen]
    : undefined
  if (definition === undefined) {
    return { error: `"${chosen}" is not a declared pipeline: ${listed('declared pipelines', declared)}` }
  }
  return { name: chosen, pipeline: withSegments(definition, config.segments) }
}

/** The distinct base branches of the config's pipelines, in the order the pipelines are declared. */
export function baseBranchesOf(config: Pick<FactoryConfig, 'pipelines'>): string[] {
  return [...new Set(Object.values(config.pipelines).map((pipeline) => pipeline.baseBranch))]
}
