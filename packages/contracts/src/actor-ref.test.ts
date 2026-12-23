import { describe, expect, it } from 'vitest'
import { ActorRef } from './actor-ref.ts'
import { FeatureName, TicketId } from './ids.ts'

const feature = FeatureName.parse('invoices')
const ticket = TicketId.parse('01')

describe('the ref of a feature alone', () => {
  const ref = new ActorRef(feature)

  it('is named feature, labelled the feature, and run by the actor feature', () => {
    expect({ name: ref.name, label: ref.label, actorId: ref.actorId }).toEqual({
      name: 'feature',
      label: 'the feature',
      actorId: 'feature',
    })
  })

  it('keys its working copy and its attempts as the records and replay do', () => {
    expect(ref.workingCopyKey).toBe('invoices/')
    expect(ref.attemptKey('plan', 2)).toBe('feature plan #2')
  })

  it("keys its attempts in the run's trace with no ticket before the step", () => {
    expect(ref.traceKey('plan', 2)).toBe('/plan/2')
  })
})

describe('the ref of a ticket', () => {
  const ref = new ActorRef(feature, ticket)

  it("is named after the ticket's id, labelled ticket <id>, and run by the actor ticket-<id>", () => {
    expect({ name: ref.name, label: ref.label, actorId: ref.actorId }).toEqual({
      name: '01',
      label: 'ticket 01',
      actorId: 'ticket-01',
    })
  })

  it('keys its working copy and its attempts as the records and replay do', () => {
    expect(ref.workingCopyKey).toBe('invoices/01')
    expect(ref.attemptKey('implement', 3)).toBe('01 implement #3')
  })

  it("keys its attempts in the run's trace by the ticket's id, the step and the attempt", () => {
    expect(ref.traceKey('implement', 3)).toBe('01/implement/3')
  })
})

describe('a ref built from the plain pair', () => {
  it('is the ref of the ticket the pair names', () => {
    expect(ActorRef.of({ feature, ticket })).toStrictEqual(new ActorRef(feature, ticket))
  })

  it('is the ref of the feature when the pair names no ticket', () => {
    expect(ActorRef.of({ feature, ticket: undefined })).toStrictEqual(new ActorRef(feature))
  })
})

describe('a ref made for a ticket', () => {
  it('is the ref built from the feature and the ticket', () => {
    expect(ActorRef.forTicket(feature, ticket)).toStrictEqual(new ActorRef(feature, ticket))
  })
})

describe("a ref read back from its actor's id", () => {
  it.each([
    ['the feature', new ActorRef(feature)],
    ['a ticket', new ActorRef(feature, ticket)],
  ])('equals the ref of %s it was built from', (_, ref) => {
    expect(ActorRef.ofActor(ref.actorId, feature)).toStrictEqual(ref)
  })

  it.each([
    ['feature', undefined],
    ['ticket-01', '01'],
    ['ticket-add-login', 'add-login'],
  ])('reads the ticket of the past actor id %s', (actorId, expected) => {
    expect(ActorRef.ofActor(actorId, feature)?.ticket).toBe(expected)
  })

  it.each(['runStep', 'feature-01', 'ticket', 'ticket-', 'ticket-Not Kebab'])(
    'reads no ref from %j, which neither a feature nor a ticket runs under',
    (actorId) => {
      expect(ActorRef.ofActor(actorId, feature)).toBeUndefined()
    },
  )
})

describe("a ref's names, for a reader that does not know the feature's name", () => {
  it.each([
    {
      actor: 'the feature',
      of: undefined,
      names: { name: 'feature', label: 'the feature', actorId: 'feature', key: 'feature plan #2' },
    },
    {
      actor: 'a ticket',
      of: ticket,
      names: { name: '01', label: 'ticket 01', actorId: 'ticket-01', key: '01 plan #2' },
    },
  ])('are those of the ref of $actor', ({ of, names }) => {
    expect({
      name: ActorRef.nameOf(of),
      label: ActorRef.labelOf(of),
      actorId: ActorRef.actorIdOf(of),
      key: ActorRef.attemptKeyOf({ ticket: of, step: 'plan', attempt: 2 }),
    }).toEqual(names)
  })

  it.each([
    ['feature', undefined],
    ['ticket-01', '01'],
    ['runStep', undefined],
    ['ticket-', ''],
    ['ticket-Not Kebab', 'Not Kebab'],
  ])("reads from the actor's id %j the ticket %j, unchecked as past traces were read", (actorId, expected) => {
    expect(ActorRef.ticketOfActor(actorId)).toBe(expected)
  })
})
