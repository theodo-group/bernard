import { describe, expect, it } from 'vitest'
import { factoryConfigSchema, resolvePipeline } from '#contracts/config.ts'
import { endingOf } from '#contracts/ending.ts'
import { deliveryGraphs, downstreamGraph } from '#contracts/pipeline.ts'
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

      it('resolves the maintenance pipeline of a config that declares nothing', () => {
        const config = parse({}).data
        const resolved = config && resolvePipeline(config, 'maintenance')
        if (resolved === undefined || 'error' in resolved) {
          throw new Error('maintenance does not resolve')
        }
        const { pipeline } = resolved
        expect(recorded(pipeline.upstream.steps)).toMatchObject({
          scope: { command: 'bernard maintenance scope', onPass: 'app-hygiene' },
          'app-hygiene': coreStep({ handoff: 'hygiene', onPass: 'test-hygiene' }),
          'test-hygiene': coreStep({ handoff: 'hygiene', onPass: 'tickets' }),
          tickets: coreStep({ onPass: 'DELIVER' }),
        })
        expect(pipeline.decisions).toBe('decide-and-log')
        expect(pipeline.delivery.pullRequests).toBe('per-ticket')
        const graphs = Object.entries(deliveryGraphs(pipeline.delivery))
        expect(graphs.map(([name, graph]) => [name, graph.start, endingOf(graph)])).toEqual([
          ['vulnerabilities', 'upgrade-dependencies', 'ready-for-review'],
          ['review-comments', 'address-comments', 'ready-for-review'],
          ['app-hygiene', 'improve-app', 'ready-for-review'],
          ['test-hygiene', 'improve-tests', 'ready-for-review'],
        ])
        expect(endingOf(downstreamGraph(pipeline))).toBe('report')
      })

      it('keeps the maintenance tickets out of the overlay and of the rendered folders', () => {
        const config = parse({ harness: 'claude-code', paths: { features: 'specs' } }).data
        const projectFiles = { write: ['!(.factory|.claude)', '!(.factory|.claude)/**'] }
        expect(config?.pipelines.maintenance?.scopes).toEqual({
          'app-hygiene': { write: ['specs/*/tickets/**'] },
          'test-hygiene': { write: ['specs/*/tickets/**'] },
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
