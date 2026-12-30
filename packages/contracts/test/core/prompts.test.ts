import { describe, expect, it } from 'vitest'
import * as core from '#contracts/core/core.ts'
import { coreSlots } from '#contracts/core/slots.ts'
import { OutcomeSchema } from '#contracts/handoffs/handoff.ts'
import { resolveSlots } from '#contracts/prompt/slots.ts'

const context = {
  harness: { name: 'claude-code', skillsDir: '.claude/skills', subagentTool: 'Agent', contextFile: 'CLAUDE.md' },
  forge: {},
  project: { name: 'Acme', language: 'English' },
  paths: { features: 'docs/features', scratch: 'tmp/factory' },
}
const ctx = { ...context, slots: resolveSlots(coreSlots, { values: {}, ctx: context }) }

const texts: Record<string, string> = Object.fromEntries(
  Object.entries(core).flatMap(([name, value]) => {
    if (typeof value === 'function') {
      return [[name, value().text(ctx)]]
    }
    return 'prompt' in value ? [[name, value.prompt.text(ctx)]] : []
  }),
)

const HEADLESS = 'You run headless: nobody answers a question. Decide and log the decision, or return `blocked`.'

const named = (matches: (text: string) => boolean) =>
  Object.entries(texts)
    .filter(([, text]) => matches(text))
    .map(([name]) => name)

describe('the core prompts', () => {
  it('cover every prompt and reviewer the core exports', () => {
    expect(Object.keys(texts).toSorted()).toEqual([
      'addressComments',
      'applyReview',
      'ciFix',
      'codeReview',
      'implement',
      'improveApp',
      'improveTests',
      'maintenanceTickets',
      'optimise',
      'prepare',
      'report',
      'reviewQuality',
      'reviewSecurityBugs',
      'reviewTests',
      'tickets',
      'upgradeDependencies',
      'validate',
    ])
  })

  it('tell the tickets step that a ticket whose code others need ends on merge, and never speak of ready-for-review or stacking', () => {
    const dependsOn = OutcomeSchema.shape.tickets.unwrap().element.shape.dependsOn.description ?? ''
    for (const text of [texts['tickets'] ?? '', dependsOn]) {
      expect(text).not.toContain('ready-for-review')
      expect(text).not.toMatch(/stack/i)
    }
    expect(texts['tickets']).toContain(
      'A ticket whose code others need ends on `merge`: its dependents start once it has landed. A dependent of a ticket that ends on `report` reads its report, not its code.',
    )
    expect(texts['tickets']).toContain('and its ending (`merge` or `report`)')
    expect(dependsOn).toContain(
      'A ticket whose code others need ends on `merge`; a dependent of a ticket that ends on `report` reads its report, not its code.',
    )
  })

  it('never speak of an open question', () => {
    expect(named((text) => /open question/i.test(text))).toEqual([])
  })

  it('tell every headless agent to log the decision it takes, or to return blocked', () => {
    expect(named((text) => text.includes('You run headless'))).toEqual(named((text) => text.includes(HEADLESS)))
    expect(named((text) => text.includes(HEADLESS))).toEqual([
      'applyReview',
      'ciFix',
      'implement',
      'prepare',
      'report',
      'validate',
    ])
  })

  it('answer a finding implement and apply-review will not fix with a logged decision', () => {
    const questioned = (who: string) =>
      `- \`questioned\`, with the \`decision\` it logged: the ${who} found again a defect your previous handoff contested, and you still will not fix it. You may not contest it twice: fix it, or log in \`decisions\` the decision to keep the code, with "fix it" as the other option and why you chose otherwise, and name its \`id\` in the verdict.`
    expect(texts['implement']).toContain(questioned('validator'))
    expect(texts['applyReview']).toContain(questioned('review'))
  })

  it('raise an arbitration of the code review as a logged decision, keeping both findings', () => {
    expect(texts['codeReview']).toContain(
      'keep both findings and log in `decisions` the fix you choose, naming both findings, with the other fix as an option and why.',
    )
    expect(texts['codeReview']).toContain('- Decisions: <n>')
  })

  it('return blocked on a file outside the scope, rather than leave a criterion open', () => {
    expect(texts['implement']).toContain('leave that AC and return `blocked`, naming it and the files it would need')
    expect(texts['tickets']).toContain(
      'a file no step of its graph may write makes the step return `blocked`, naming the file.',
    )
    expect(texts['upgradeDependencies']).toContain(
      'One that needs another file is left out: return `blocked`, naming the file.',
    )
  })
})
