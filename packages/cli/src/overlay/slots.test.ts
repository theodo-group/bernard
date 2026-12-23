import { defineAgent, definePrompt, factoryConfigSchema, interactive, z } from '@bernard/contracts/config'
import type { CoreContext } from '@bernard/contracts/core/slots'
import { describe, expect, it } from 'vitest'
import { slotDetail, slotList, slotRows } from './slots.ts'
import { RENDERED_FOLDERS } from './targets.ts'

const build = definePrompt(z.strictObject({}), (_params, { slots }: CoreContext) => `Build. ${slots.checks.command}`)
const plan = definePrompt(z.strictObject({}), (_params, { slots }: CoreContext) => `Plan. ${slots.context.sources}`)
const judge = defineAgent({
  name: 'judge',
  description: 'Judges the tests.',
  prompt: definePrompt(z.strictObject({}), (_params, { slots }: CoreContext) => slots.review.tests.criteria)(),
})

const config = factoryConfigSchema(RENDERED_FOLDERS).parse({
  harness: 'claude-code',
  project: { name: 'Acme' },
  adapters: { forge: { type: 'github' } },
  slots: { checks: { command: 'Run `make check`.\nThen `make lint`.' } },
  ownSlots: { release: { notes: 'CHANGELOG.md' } },
  skills: { 'build-by-hand': { description: 'Builds.', prompt: build() } },
  pipelines: {
    main: {
      upstream: {
        start: 'plan',
        steps: {
          plan: interactive(plan(), { description: 'Plans.', onPass: 'tickets' }),
          tickets: { prompt: 'Cut the tickets.', onPass: 'DELIVER' },
        },
      },
      delivery: {
        graphs: {
          ticket: {
            start: 'build',
            steps: {
              build: { prompt: build(), subagents: [judge], onPass: 'report' },
              report: { prompt: 'Report.', onPass: 'DONE' },
            },
          },
        },
      },
    },
  },
})

const rows = slotRows(config)
const rowOf = (path: string) => {
  const row = rows.find((each) => each.path === path)
  if (row === undefined) {
    throw new Error(`no row ${path}`)
  }
  return row
}

describe('the slots of a project', () => {
  it('names the steps and the skills whose prompts read a slot, each once', () => {
    const { step, skill } = rowOf('checks.command').readBy
    expect(step).toContain('build')
    expect(step).not.toContain('plan')
    expect(step).toEqual([...new Set(step)])
    expect(skill).toEqual(['build-by-hand'])
  })

  it('names an interactive step and a subagent that read a slot', () => {
    expect(rowOf('context.sources').readBy.step).toContain('plan')
    expect(rowOf('review.tests.criteria').readBy.subagent).toContain('judge')
  })

  it('names every agent step as a reader of the decision threshold its launch reads', () => {
    const { step, subagent } = rowOf('decisionThreshold').readBy
    expect(step).toEqual(expect.arrayContaining(['tickets', 'build', 'report']))
    expect(step).not.toContain('plan')
    expect(subagent).toEqual([])
  })

  it("lists each slot with what to put there, whose text it is and the text's first line", () => {
    const list = slotList(rows)
    expect(list).toContain('checks.command (yours)\n  The command that runs your checks.\n  Read by: steps ')
    expect(list).toContain('\n  Text: Run `make check`.…\n')
    expect(list).toContain('context.sources (default)\n')
  })

  it("lists the project's own slot, which no prompt reads and nothing describes", () => {
    expect(slotList(rows)).toContain(
      'release.notes (default)\n  Read by: no prompt of this config\n  Text: CHANGELOG.md',
    )
  })

  it('shows one slot whole, with the default the project replaced', () => {
    const detail = slotDetail(rowOf('checks.command'))
    expect(detail).toContain('Yours:\n\nRun `make check`.\nThen `make lint`.')
    expect(detail).toContain('Default:\n\nThe check command documented in `CLAUDE.md`')
    expect(slotDetail(rowOf('context.sources'))).not.toContain('Yours:')
  })
})
