import { ActorId } from '@bernard/contracts/actor-id'
import { DecisionId, type FeatureName, type TicketId } from '@bernard/contracts/ids'
import { inScope } from '@bernard/orchestrator/session/write-scope'
import { FeatureView } from '@bernard/orchestrator/status/feature-view'
import type { WaitingView } from '@bernard/orchestrator/status/standing'
import { id } from '@bernard/testing/ids'
import { describe, expect, it } from 'vitest'
import { parseCommandLine } from '#cli/commands/command-line.ts'
import { HOSTILE } from '#cli-test/helpers/hostile-text.ts'
import { parseEvent } from './command-line-event.ts'
import { resumeCommand } from './resume-command.ts'
import { waitLines } from './waits.ts'

const FLAGS = ['-C', 'apps/one', '-m', 'sonnet', '-y']
const RESUME = 'bernard resume invoices -C apps/one -m sonnet -y'

const decision = {
  id: DecisionId.parse('currency'),
  question: 'Which currency?',
  choice: 'EUR',
  why: 'The client invoices in euros.',
  options: ['USD'],
}

const parked = { state: 'waiting', step: id.defaultStep('implement'), on: 'retry' } as const

/** The lines that answer one waiting actor, as a stalled run prints them under it. */
function resumeLines(
  feature: FeatureName,
  { ticket, actor, flags }: { ticket: TicketId | undefined; actor: WaitingView; flags: string[] },
): string[] {
  const view = new FeatureView(
    ticket === undefined
      ? { feature, upstream: actor, tickets: [] }
      : { feature, upstream: { state: 'done' }, tickets: [{ ticket, ...actor }] },
  )
  return waitLines(view, flags)
    .slice(1)
    .map((line) => line.trimStart())
}

describe('the commands that resume a waiting actor', () => {
  it('approves a gate, asks for changes when the gate sends them back, and records the merge of its pull request', () => {
    expect(
      resumeLines(id.FEATURE, {
        ticket: id.FIRST_TICKET,
        actor: {
          state: 'waiting',
          step: id.defaultStep('human-review'),
          on: 'human',
          accepts: ['gate.approved', 'gate.changesRequested', 'pr.merged'],
        },
        flags: FLAGS,
      }),
    ).toEqual([
      `${RESUME} -t 01 --approve`,
      `${RESUME} -t 01 --request-changes "<feedback>"`,
      `${RESUME} -t 01 --merged`,
    ])
  })

  it("records the merge of a document's pull request, which no approval passes", () => {
    expect(
      resumeLines(id.FEATURE, {
        ticket: undefined,
        actor: {
          state: 'waiting',
          step: id.defaultStep('spec'),
          on: 'human',
          accepts: ['gate.changesRequested', 'pr.merged'],
        },
        flags: FLAGS,
      }),
    ).toEqual([`${RESUME} --request-changes "<feedback>"`, `${RESUME} --merged`])
  })

  it('completes an interactive step with --upstream-done', () => {
    expect(
      resumeLines(id.FEATURE, {
        ticket: undefined,
        actor: { state: 'waiting', step: id.defaultStep('spec'), on: 'human', accepts: ['step.completed'] },
        flags: ['--cwd', 'apps/one'],
      }),
    ).toEqual(['bernard resume invoices --cwd apps/one --upstream-done'])
  })

  it('lists each decision with its choice, then keeps them all, or answers every one of them', () => {
    const vat = { id: DecisionId.parse('vat'), question: 'Is VAT included?', choice: 'Yes', why: 'The spec says so.' }
    expect(
      resumeLines(id.FEATURE, {
        ticket: id.SECOND_TICKET,
        actor: { state: 'waiting', step: id.defaultStep('implement'), on: 'answers', decisions: [decision, vat] },
        flags: FLAGS,
      }),
    ).toEqual([
      'currency: Which currency? Chosen: EUR (or USD)',
      'vat: Is VAT included? Chosen: Yes',
      `${RESUME} -t 02 --keep`,
      `${RESUME} -t 02 --answer=currency="<text>" --answer=vat="<text>"`,
    ])
  })

  it('retries a parked step', () => {
    expect(
      resumeLines(id.FEATURE, {
        ticket: id.THIRD_TICKET,
        actor: { state: 'waiting', step: id.defaultStep('validate'), on: 'retry' },
        flags: FLAGS,
      }),
    ).toEqual([`${RESUME} -t 03 --retry`])
  })

  it("offers the files a ticket's step restored as an allowance, quoted", () => {
    expect(
      resumeLines(id.FEATURE, {
        ticket: id.THIRD_TICKET,
        actor: { ...parked, restored: ['.github/ci.yml', 'my docs/*.md'] },
        flags: FLAGS,
      }),
    ).toEqual([`${RESUME} -t 03 --retry`, `${RESUME} -t 03 --allow=.github/ci.yml --allow='my docs/[*].md'`])
  })

  it('offers a restored path as the glob that matches it alone', () => {
    expect(
      resumeLines(id.FEATURE, {
        ticket: id.THIRD_TICKET,
        actor: { ...parked, restored: ['app/[id]/page.tsx'] },
        flags: FLAGS,
      }),
    ).toEqual([`${RESUME} -t 03 --retry`, `${RESUME} -t 03 --allow='app/[[]id]/page.tsx'`])
  })

  it("offers no allowance to the feature's own step, which holds for no ticket", () => {
    expect(resumeLines(id.FEATURE, { ticket: undefined, actor: { ...parked, restored: ['a'] }, flags: FLAGS })).toEqual(
      [`${RESUME} --retry`],
    )
  })

  it('quotes a flag value the shell would split', () => {
    expect(
      resumeLines(id.FEATURE, {
        ticket: id.THIRD_TICKET,
        actor: { state: 'waiting', step: id.defaultStep('validate'), on: 'retry' },
        flags: ['--cwd', 'my apps/one'],
      }),
    ).toEqual(["bernard resume invoices --cwd 'my apps/one' -t 03 --retry"])
  })

  it('leaves a safe word and a placeholder bare, and quotes any other word as the shell does', () => {
    expect(resumeCommand({ actorId: new ActorId(id.FEATURE), flags: ['<dir>', 'a b', "it's"] })).toBe(
      "bernard resume invoices <dir> 'a b' 'it'\\''s'",
    )
  })

  it('quotes the decision ids, which come from a session', () => {
    const shell = { id: DecisionId.parse("it's $(rm -rf ~)"), question: 'Which shell?', choice: 'bash', why: 'POSIX.' }
    expect(
      resumeLines(id.FEATURE, {
        ticket: id.FIRST_TICKET,
        actor: { state: 'waiting', step: id.defaultStep('implement'), on: 'answers', decisions: [shell] },
        flags: [],
      }),
    ).toEqual([
      "it's $(rm -rf ~): Which shell? Chosen: bash",
      'bernard resume invoices -t 01 --keep',
      `bernard resume invoices -t 01 --answer='it'\\''s $(rm -rf ~)'="<text>"`,
    ])
  })
})

const eventOf = (...words: string[]) => parseEvent('resume', parseCommandLine(['resume', 'invoices', ...words]).values)

describe('the commands a human pastes back', () => {
  it('suggests the allowance of a file whose name starts with a dash in the = form, which the command line accepts', () => {
    const [, allow = ''] = resumeLines(id.FEATURE, {
      ticket: id.THIRD_TICKET,
      actor: { ...parked, restored: ['-x.md'] },
      flags: [],
    })

    expect(allow).toBe('bernard resume invoices -t 03 --allow=-x.md')
    expect(eventOf('-t', '03', '--allow=-x.md')).toEqual({
      ticket: id.THIRD_TICKET,
      event: { type: 'allow', paths: ['-x.md'] },
    })
    expect(inScope('-x.md', '-x.md')).toBe(true)
  })

  it('reads back the quoted allowance of a path with a space and glob characters as the glob of that path alone', () => {
    const [, allow = ''] = resumeLines(id.FEATURE, {
      ticket: id.THIRD_TICKET,
      actor: { ...parked, restored: ['my docs/*.md'] },
      flags: [],
    })

    expect(allow).toBe("bernard resume invoices -t 03 --allow='my docs/[*].md'")
    expect(eventOf('-t', '03', '--allow=my docs/[*].md')).toEqual({
      ticket: id.THIRD_TICKET,
      event: { type: 'allow', paths: ['my docs/[*].md'] },
    })
    expect(inScope('my docs/*.md', 'my docs/[*].md')).toBe(true)
    expect(inScope('my docs/a.md', 'my docs/[*].md')).toBe(false)
  })

  it('suggests the answer to a decision whose id starts with a dash in the = form, which the command line accepts', () => {
    const dashed = { id: DecisionId.parse('-x'), question: 'Which x?', choice: 'y', why: 'Because.' }
    const answer =
      resumeLines(id.FEATURE, {
        ticket: id.FIRST_TICKET,
        actor: { state: 'waiting', step: id.defaultStep('implement'), on: 'answers', decisions: [dashed] },
        flags: [],
      }).at(-1) ?? ''

    expect(answer).toBe('bernard resume invoices -t 01 --answer=-x="<text>"')
    expect(eventOf('-t', '01', '--answer=-x=<text>')).toEqual({
      ticket: id.FIRST_TICKET,
      event: { type: 'decisions.answered', answers: new Map([['-x', '<text>']]) },
    })
  })
})

describe("a decision's text in the commands that resume a waiting actor", () => {
  const answering = (decisions: Extract<WaitingView, { on: 'answers' }>['decisions']) =>
    resumeLines(id.FEATURE, {
      ticket: id.FIRST_TICKET,
      actor: { state: 'waiting', step: id.defaultStep('implement'), on: 'answers', decisions },
      flags: [],
    })

  it.for(HOSTILE)(
    'keeps the id, question, choice and options on one line, %s spelled out',
    ([, char, shown, spelled]) => {
      expect(
        answering([
          {
            id: DecisionId.parse(`id${char}1`),
            question: `Which${char}currency?`,
            choice: `EUR${char}1`,
            why: 'The client invoices in euros.',
            options: [`USD${char}1`, `GBP${char}1`],
          },
        ]),
      ).toEqual([
        `id${shown}1: Which${shown}currency? Chosen: EUR${shown}1 (or USD${shown}1, GBP${shown}1)`,
        'bernard resume invoices -t 01 --keep',
        `bernard resume invoices -t 01 --answer='id${spelled}1'="<text>"`,
      ])
    },
  )

  it('suggests the answer to a decision whose id holds two spaces, which the command line reads back as that id', () => {
    const spaced = DecisionId.parse('vat  rate')

    expect(answering([{ id: spaced, question: 'VAT?', choice: 'Yes', why: 'Spec.' }]).at(-1)).toBe(
      `bernard resume invoices -t 01 --answer='vat  rate'="<text>"`,
    )
    expect(eventOf('-t', '01', '--answer=vat  rate=<text>')).toEqual({
      ticket: id.FIRST_TICKET,
      event: { type: 'decisions.answered', answers: new Map([['vat  rate', '<text>']]) },
    })
  })

  it('keeps the suggested answer to a decision whose id holds a line break on one line, though pasted it names no decision', () => {
    const forged = { id: DecisionId.parse('vat\nticket 03  DONE'), question: 'VAT?', choice: 'Yes', why: 'Spec.' }

    expect(answering([forged])).toEqual([
      'vat ticket 03 DONE: VAT? Chosen: Yes',
      'bernard resume invoices -t 01 --keep',
      `bernard resume invoices -t 01 --answer='vat\\u000aticket 03  DONE'="<text>"`,
    ])
  })

  it('suggests an answer to a decision whose id looks like a placeholder, quoted so the shell redirects nothing', () => {
    const placeholder = DecisionId.parse('<Makefile>')

    expect(answering([{ id: placeholder, question: 'VAT?', choice: 'Yes', why: 'Spec.' }]).at(-1)).toBe(
      `bernard resume invoices -t 01 --answer='<Makefile>'="<text>"`,
    )
    expect(eventOf('-t', '01', '--answer=<Makefile>=<text>')).toEqual({
      ticket: id.FIRST_TICKET,
      event: { type: 'decisions.answered', answers: new Map([['<Makefile>', '<text>']]) },
    })
  })
})

describe('the allow command of a restored path that looks like a placeholder', () => {
  it('quotes the path so the shell redirects nothing', () => {
    expect(
      resumeLines(id.FEATURE, {
        ticket: id.FIRST_TICKET,
        actor: {
          state: 'waiting',
          step: id.defaultStep('implement'),
          on: 'retry',
          restored: ['<a>'],
        },
        flags: [],
      }).at(-1),
    ).toBe("bernard resume invoices -t 01 --allow='<a>'")
  })
})
