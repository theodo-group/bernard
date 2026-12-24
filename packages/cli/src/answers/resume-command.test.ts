import { ActorId } from '@bernard/contracts/actor-id'
import { DecisionId, type FeatureName, type TicketId } from '@bernard/contracts/ids'
import { FeatureView } from '@bernard/orchestrator/status/feature-view'
import type { WaitingView } from '@bernard/orchestrator/status/standing'
import { id } from '@bernard/testing/ids'
import { describe, expect, it } from 'vitest'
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
      `${RESUME} -t 02 --answer currency="<text>" --answer vat="<text>"`,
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
    const parked = { state: 'waiting', step: id.defaultStep('implement'), on: 'retry' } as const
    expect(
      resumeLines(id.FEATURE, {
        ticket: id.THIRD_TICKET,
        actor: { ...parked, restored: ['.github/ci.yml', 'my docs/*.md'] },
        flags: FLAGS,
      }),
    ).toEqual([`${RESUME} -t 03 --retry`, `${RESUME} -t 03 --allow .github/ci.yml --allow 'my docs/[*].md'`])
  })

  it('offers a restored path as the glob that matches it alone', () => {
    const parked = { state: 'waiting', step: id.defaultStep('implement'), on: 'retry' } as const
    expect(
      resumeLines(id.FEATURE, {
        ticket: id.THIRD_TICKET,
        actor: { ...parked, restored: ['app/[id]/page.tsx'] },
        flags: FLAGS,
      }),
    ).toEqual([`${RESUME} -t 03 --retry`, `${RESUME} -t 03 --allow 'app/[[]id]/page.tsx'`])
  })

  it("offers no allowance to the feature's own step, which holds for no ticket", () => {
    const parked = { state: 'waiting', step: id.defaultStep('implement'), on: 'retry' } as const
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
      `bernard resume invoices -t 01 --answer 'it'\\''s $(rm -rf ~)'="<text>"`,
    ])
  })
})
