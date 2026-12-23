import { describe, expect, it } from 'vitest'
import { FeatureName, TicketId } from './ids.ts'
import { Owner } from './owner.ts'

const feature = FeatureName.parse('invoices')
const ticket = TicketId.parse('01')

describe('the owner of a feature alone', () => {
  const owner = new Owner(feature)

  it('is named feature, labelled the feature, and run by the actor feature', () => {
    expect({ name: owner.name, label: owner.label, actorId: owner.actorId }).toEqual({
      name: 'feature',
      label: 'the feature',
      actorId: 'feature',
    })
  })

  it('keys its working copy and its attempts as the records and replay do', () => {
    expect(owner.workingCopyKey).toBe('invoices/')
    expect(owner.attemptKey('plan', 2)).toBe('feature plan #2')
  })

  it("keys its attempts in the run's trace with no ticket before the step", () => {
    expect(owner.traceKey('plan', 2)).toBe('/plan/2')
  })
})

describe('the owner of a ticket', () => {
  const owner = new Owner(feature, ticket)

  it("is named after the ticket's id, labelled ticket <id>, and run by the actor ticket-<id>", () => {
    expect({ name: owner.name, label: owner.label, actorId: owner.actorId }).toEqual({
      name: '01',
      label: 'ticket 01',
      actorId: 'ticket-01',
    })
  })

  it('keys its working copy and its attempts as the records and replay do', () => {
    expect(owner.workingCopyKey).toBe('invoices/01')
    expect(owner.attemptKey('implement', 3)).toBe('01 implement #3')
  })

  it("keys its attempts in the run's trace by the ticket's id, the step and the attempt", () => {
    expect(owner.traceKey('implement', 3)).toBe('01/implement/3')
  })
})

describe('an owner built from the plain pair', () => {
  it('is the owner of the ticket the pair names', () => {
    expect(Owner.of({ feature, ticket })).toStrictEqual(new Owner(feature, ticket))
  })

  it('is the owner of the feature when the pair names no ticket', () => {
    expect(Owner.of({ feature, ticket: undefined })).toStrictEqual(new Owner(feature))
  })
})

describe("an owner read back from its actor's id", () => {
  it.each([
    ['the feature', new Owner(feature)],
    ['a ticket', new Owner(feature, ticket)],
  ])('equals the owner of %s it was built from', (_, owner) => {
    expect(Owner.ofActor(owner.actorId, feature)).toStrictEqual(owner)
  })

  it.each([
    ['feature', undefined],
    ['ticket-01', '01'],
    ['ticket-add-login', 'add-login'],
  ])('reads the ticket of the past actor id %s', (actorId, expected) => {
    expect(Owner.ofActor(actorId, feature).ticket).toBe(expected)
  })

  it.each(['runStep', 'feature-01', 'ticket', 'ticket-', 'ticket-Not Kebab'])(
    'reads no ticket from %j, which no ticket runs',
    (actorId) => {
      const owner = Owner.ofActor(actorId, feature)
      expect({ ticket: owner.ticket, name: owner.name, feature: owner.feature }).toEqual({
        ticket: undefined,
        name: 'feature',
        feature: 'invoices',
      })
    },
  )
})

describe("an owner's names, for a reader that does not know the feature's name", () => {
  it.each([
    {
      owner: 'the feature',
      of: undefined,
      names: { name: 'feature', label: 'the feature', actorId: 'feature', key: 'feature plan #2' },
    },
    {
      owner: 'a ticket',
      of: ticket,
      names: { name: '01', label: 'ticket 01', actorId: 'ticket-01', key: '01 plan #2' },
    },
  ])('are those of the owner of $owner', ({ of, names }) => {
    expect({
      name: Owner.nameOf(of),
      label: Owner.labelOf(of),
      actorId: Owner.actorIdOf(of),
      key: Owner.attemptKeyOf({ ticket: of, step: 'plan', attempt: 2 }),
    }).toEqual(names)
  })

  it.each([
    ['feature', undefined],
    ['ticket-01', '01'],
    ['runStep', undefined],
    ['ticket-', ''],
    ['ticket-Not Kebab', 'Not Kebab'],
  ])("reads from the actor's id %j the ticket %j, unchecked as past traces were read", (actorId, expected) => {
    expect(Owner.ticketOfActor(actorId)).toBe(expected)
  })
})
