import { describe, expect, it } from 'vitest'
import { factoryConfigSchema, resolvePipeline } from '#contracts/config.ts'
import { withCoreSegments } from '#contracts/pipeline/core-pipelines.ts'
import { MERGE_SEGMENT } from '#contracts/pipeline/default-segments.ts'
import { endingOf } from '#contracts/pipeline/ending.ts'
import {
  deliveryGraphs,
  downstreamGraph,
  PipelineDefinitionSchema,
  pipelineProblems,
} from '#contracts/pipeline/pipeline.ts'
import { agentStep, coreStep, recorded } from '#contracts-test/agent.ts'

const RENDERED = {
  'claude-code': ['.claude/**'],
  pi: ['.pi/**'],
  copilot: ['.github/agents/**', '.github/skills/**'],
}

const ConfigSchema = factoryConfigSchema(RENDERED)

describe('the config', () => {
  describe('named pipelines', () => {
    const base = { harness: 'pi', project: { name: 'Acme' }, adapters: { forge: { type: 'github' } } }
    const parse = (extra: Record<string, unknown>) => ConfigSchema.safeParse({ ...base, ...extra })
    const review = { start: 'review', exits: ['done'], steps: { review: agentStep({ onPass: 'done' }) } }
    const messages = (extra: Record<string, unknown>) =>
      parse(extra).error?.issues.map((issue) => `${issue.path.join('.')}: ${issue.message}`) ?? []

    describe('the segment and the pipeline of the core', () => {
      it('scopes the optimise step to the features folder and branches it from the default pipeline', () => {
        const config = parse({
          paths: { features: 'specs' },
          pipelines: { bugfix: { baseBranch: 'release' }, feature: { baseBranch: 'develop' } },
          defaultPipeline: 'feature',
        }).data
        expect(config?.pipelines.optimise?.baseBranch).toBe('develop')
        expect(config?.pipelines.optimise?.scopes).toEqual({
          'optimise--optimise': { write: ['.factory/**', '.pi/**', 'specs/*/optimise.json'] },
        })
      })

      it('branches the optimise step from the first declared pipeline when none is the default', () => {
        const config = parse({ pipelines: { bugfix: { baseBranch: 'release' }, feature: { baseBranch: 'develop' } } })
        expect(config.data?.pipelines.optimise?.baseBranch).toBe('release')
      })

      it.each([
        ['claude-code', ['.claude/**']],
        ['pi', ['.pi/**']],
        ['copilot', ['.github/agents/**', '.github/skills/**']],
      ] as const)('lets the optimise step write the rendered folder of %s', (harness, folders) => {
        const config = parse({ harness }).data
        expect(config?.pipelines.optimise?.scopes?.['optimise--optimise']?.write).toEqual([
          '.factory/**',
          ...folders,
          'docs/features/*/optimise.json',
        ])
      })

      it('resolves the optimise pipeline of a config that declares nothing', () => {
        const config = parse({}).data
        const resolved = config && resolvePipeline(config, 'optimise')
        if (resolved === undefined || 'error' in resolved) {
          throw new Error('optimise does not resolve')
        }
        expect(resolved.pipeline.upstream).toEqual({
          start: 'scope',
          steps: {
            scope: { command: 'bernard optimise scope', onPass: 'tickets', onExhausted: 'BLOCK' },
            tickets: { command: 'bernard optimise tickets', onPass: 'DELIVER', onExhausted: 'BLOCK' },
          },
          maxFailures: 2,
        })
        expect(resolved.pipeline).not.toHaveProperty('tickets')
        expect(resolved.pipeline.decisions).toBe('decide-and-log')
        expect(resolved.pipeline.delivery.pullRequests).toBe('per-feature')
        expect(resolved.pipeline.scopes).toEqual({
          'optimise--optimise': { write: ['.factory/**', '.pi/**', 'docs/features/*/optimise.json'] },
        })
        const graph = deliveryGraphs(resolved.pipeline.delivery).optimise
        expect(graph?.start).toBe('optimise--digest')
        expect(recorded(graph?.steps['optimise--optimise'])).toEqual(
          coreStep({ handoff: 'optimise', onPass: 'merge--prepare', onExhausted: 'BLOCK' }),
        )
        expect(graph && endingOf(graph)).toBe('merge')
        expect(endingOf(downstreamGraph(resolved.pipeline))).toBe('ready-for-review')
      })

      const promptsOf = (extra: Record<string, unknown>, pipeline: string) => {
        const config = parse(extra).data
        const resolved = config && resolvePipeline(config, pipeline)
        if (resolved === undefined || 'error' in resolved) {
          throw new Error(`${pipeline} does not resolve`)
        }
        const graphs = [
          ...Object.values(deliveryGraphs(resolved.pipeline.delivery)),
          downstreamGraph(resolved.pipeline),
        ]
        return Object.fromEntries(
          graphs.flatMap(({ steps }) =>
            Object.entries(recorded(steps)).flatMap(([name, step]) => ('prompt' in step ? [[name, step.prompt]] : [])),
          ),
        )
      }

      it('tells only the optimise pipeline how to commit and describe an analysis', () => {
        const analysis = { params: { optimise: true } }
        expect(promptsOf({}, 'optimise')).toMatchObject({
          'merge--prepare': analysis,
          'ready-for-review--describe': analysis,
          'sync--prepare': { params: {} },
        })
        for (const pipeline of ['default', 'maintenance']) {
          expect(Object.values(promptsOf({}, pipeline))).not.toContainEqual(analysis)
        }
      })

      it('keeps the prompt a project gave the merge segment in the optimise pipeline', () => {
        const prepared = { ...MERGE_SEGMENT.steps.prepare, prompt: 'Commit our way.' }
        const merge = { ...MERGE_SEGMENT, steps: { ...MERGE_SEGMENT.steps, prepare: prepared } }
        expect(promptsOf({ segments: { merge } }, 'optimise')).toMatchObject({
          'merge--prepare': { freeText: true },
          'ready-for-review--describe': { params: { optimise: true } },
        })
      })

      it('tells how to commit an analysis in a merge segment whose command alone a project changed', () => {
        const land = { ...MERGE_SEGMENT.steps.land, command: 'pnpm land' }
        const merge = { ...MERGE_SEGMENT, steps: { ...MERGE_SEGMENT.steps, land } }
        expect(promptsOf({ segments: { merge } }, 'optimise')).toMatchObject({
          'merge--prepare': { params: { optimise: true } },
        })
      })

      it('resolves the maintenance pipeline of a config that declares nothing', () => {
        const config = parse({}).data
        const resolved = config && resolvePipeline(config, 'maintenance')
        if (resolved === undefined || 'error' in resolved) {
          throw new Error('maintenance does not resolve')
        }
        const { pipeline } = resolved
        expect(recorded(pipeline.upstream.steps)).toMatchObject({
          scope: { command: 'bernard maintenance scope', onPass: 'tickets' },
          tickets: coreStep({ onPass: 'DELIVER' }),
        })
        expect(pipeline.decisions).toBe('decide-and-log')
        expect(pipeline.delivery.pullRequests).toBe('per-ticket')
        const graphs = Object.entries(deliveryGraphs(pipeline.delivery))
        expect(graphs.map(([name, graph]) => [name, graph.start, endingOf(graph)])).toEqual([
          ['vulnerabilities', 'upgrade-dependencies', 'report'],
          ['review-comments', 'address-comments', 'report'],
          ['app-hygiene', 'improve-app', 'report'],
          ['test-hygiene', 'improve-tests', 'report'],
        ])
        expect(endingOf(downstreamGraph(pipeline))).toBe('report')
      })

      it('ends each maintenance ticket on report through ticket-report--report, after its pull request is ready', () => {
        const config = parse({}).data
        const resolved = config && resolvePipeline(config, 'maintenance')
        if (resolved === undefined || 'error' in resolved) {
          throw new Error('maintenance does not resolve')
        }
        const graphs = Object.values(deliveryGraphs(resolved.pipeline.delivery))
        expect(graphs).toHaveLength(4)
        for (const graph of graphs) {
          expect(graph.steps['ready-for-review--publish']).toMatchObject({ onPass: 'ticket-report--report' })
          expect(graph.steps['ticket-report--report']).toMatchObject({ onPass: 'DONE' })
        }
        expect(graphs.map((graph) => graph.steps['improve-app'] ?? graph.steps['improve-tests'])).toMatchObject([
          undefined,
          undefined,
          { onFail: { 'nothing-to-fix': 'ticket-report--report' } },
          { onFail: { 'nothing-to-fix': 'ticket-report--report' } },
        ])
      })

      it('loads the maintenance pipeline', () => {
        const maintenance = parse({}).data?.pipelines.maintenance
        if (maintenance === undefined) {
          throw new Error('no maintenance pipeline')
        }
        expect(pipelineProblems(maintenance, withCoreSegments({}))).toEqual([])
      })

      it('refuses a hygiene ticket graph whose report step is also a step of the downstream', () => {
        const maintenance = parse({}).data?.pipelines.maintenance
        if (maintenance === undefined) {
          throw new Error('no maintenance pipeline')
        }
        const former = PipelineDefinitionSchema.parse({
          ...maintenance,
          delivery: {
            ...maintenance.delivery,
            graphs: {
              'app-hygiene': {
                start: 'improve-app',
                steps: {
                  'improve-app': agentStep({ onPass: 'ready-for-review', onFail: { 'nothing-to-fix': 'report' } }),
                  'ready-for-review': { segment: 'ready-for-review', exits: { ready: 'report' } },
                  report: agentStep({ onPass: 'DONE' }),
                },
              },
            },
          },
        })
        expect(pipelineProblems(former, withCoreSegments({})).map(({ message }) => message)).toEqual([
          '"report" is a step of downstream and of the delivery graph "app-hygiene": step ids are one namespace: when both end on "report", one calls a segment whose step is named "report"',
        ])
      })

      it('keeps the maintenance tickets out of the overlay and of the rendered folders', () => {
        const config = parse({ harness: 'claude-code', paths: { features: 'specs' } }).data
        const projectFiles = { write: ['!(.factory|.claude)', '!(.factory|.claude)/**'] }
        expect(config?.pipelines.maintenance?.scopes).toEqual({
          tickets: { write: ['specs/*/tickets/**'] },
          'upgrade-dependencies': projectFiles,
          'address-comments': projectFiles,
          'improve-app': projectFiles,
          'improve-tests': projectFiles,
          'apply-review': projectFiles,
        })
      })

      it("keeps the maintenance tickets out of the folders of the team's harness when a local config runs another", () => {
        const config = factoryConfigSchema(RENDERED, 'claude-code').parse({ ...base, harness: 'copilot' })
        expect(config.pipelines.maintenance?.scopes['improve-app']).toEqual({
          write: ['!(.factory|.claude)', '!(.factory|.claude)/**'],
        })
      })

      it('branches the maintenance pipeline from the default pipeline', () => {
        const config = parse({
          pipelines: { bugfix: { baseBranch: 'release' }, feature: { baseBranch: 'develop' } },
          defaultPipeline: 'feature',
        }).data
        expect(config?.pipelines.maintenance?.baseBranch).toBe('develop')
      })

      it('keeps the default pipeline as it was', () => {
        const config = parse({}).data
        expect(config?.defaultPipeline).toBe('default')
        expect(config && resolvePipeline(config)).toMatchObject({ name: 'default' })
        expect(Object.keys(config?.pipelines.default?.upstream.steps ?? {})).toEqual(['tickets'])
        expect(config?.pipelines.default?.feature).toBe('required')
      })

      it('generates the feature of the maintenance and optimise pipelines, and requires it of the others', () => {
        const config = parse({ pipelines: { bugfix: {}, feature: {} }, defaultPipeline: 'feature' }).data
        expect(
          Object.fromEntries(
            Object.entries(config?.pipelines ?? {}).map(([name, pipeline]) => [name, pipeline.feature]),
          ),
        ).toEqual({ bugfix: 'required', feature: 'required', optimise: 'generated', maintenance: 'generated' })
      })

      it('refuses a segment or a pipeline with a name of the core', () => {
        expect(messages({ segments: { optimise: review } })).toEqual([
          'segments.optimise: "optimise" is a segment of the core: adapt its prompts through their params and slots, not its structure',
        ])
        expect(messages({ pipelines: { optimise: {} } })).toEqual([
          'pipelines.optimise: "optimise" is a pipeline of the core: it cannot be declared',
        ])
        expect(messages({ pipelines: { maintenance: {} } })).toEqual([
          'pipelines.maintenance: "maintenance" is a pipeline of the core: it cannot be declared',
        ])
      })

      it('lets a project graph call the segment', () => {
        const parsed = parse({
          pipelines: {
            feature: {
              delivery: {
                graphs: {
                  ticket: {
                    start: 'optimise',
                    steps: {
                      optimise: { segment: 'optimise', exits: { done: 'merge' } },
                      merge: { segment: 'merge', exits: { merged: 'DONE' } },
                    },
                  },
                },
              },
            },
          },
        })
        expect(parsed.error).toBeUndefined()
        const config = parsed.data
        const resolved = config && resolvePipeline(config, 'feature')
        expect(resolved && 'pipeline' in resolved && deliveryGraphs(resolved.pipeline.delivery).ticket?.start).toBe(
          'optimise--digest',
        )
      })
    })
  })
})
