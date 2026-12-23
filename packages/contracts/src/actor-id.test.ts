import { describe, expect, it } from 'vitest'
import { ActorId } from './actor-id.ts'
import { FeatureName, TicketId } from './ids.ts'

const feature = FeatureName.parse('invoices')
const ticket = TicketId.parse('01')

describe('the id of a feature alone', () => {
  const actorId = new ActorId(feature)

  it('is named feature, labelled the feature, and run by the actor feature', () => {
    expect({ name: actorId.name, label: actorId.label, machineId: actorId.machineId }).toEqual({
      name: 'feature',
      label: 'the feature',
      machineId: 'feature',
    })
  })

  it('keys its working copy and its attempts as the records and replay do', () => {
    expect(actorId.workingCopyKey).toBe('invoices/')
    expect(actorId.attemptKey('plan', 2)).toBe('feature plan #2')
  })

  it("keys its attempts in the run's trace with no ticket before the step", () => {
    expect(actorId.traceKey('plan', 2)).toBe('/plan/2')
  })
})

describe('the id of a ticket', () => {
  const actorId = ActorId.forTicket(feature, ticket)

  it("is named after the ticket's id, labelled ticket <id>, and run by the actor ticket-<id>", () => {
    expect({ name: actorId.name, label: actorId.label, machineId: actorId.machineId }).toEqual({
      name: '01',
      label: 'ticket 01',
      machineId: 'ticket-01',
    })
  })

  it('keys its working copy and its attempts as the records and replay do', () => {
    expect(actorId.workingCopyKey).toBe('invoices/01')
    expect(actorId.attemptKey('implement', 3)).toBe('01 implement #3')
  })

  it("keys its attempts in the run's trace by the ticket's id, the step and the attempt", () => {
    expect(actorId.traceKey('implement', 3)).toBe('01/implement/3')
  })
})

describe('the id of the feature, from any of its ids', () => {
  it.each([
    ['its ticket', ActorId.forTicket(feature, ticket)],
    ['itself', new ActorId(feature)],
  ])('is the same from %s', (_, from) => {
    expect(from.featureActorId).toStrictEqual(new ActorId(feature))
  })
})

describe('an id made where the ticket may be absent', () => {
  it('is the id of the ticket when there is one', () => {
    expect(ActorId.of(feature, ticket)).toStrictEqual(ActorId.forTicket(feature, ticket))
  })

  it('is the id of the feature when there is none', () => {
    expect(ActorId.of(feature, undefined)).toStrictEqual(new ActorId(feature))
  })
})

describe("an id read back from its machine's id", () => {
  it.each([
    ['the feature', new ActorId(feature)],
    ['a ticket', ActorId.forTicket(feature, ticket)],
  ])('equals the id of %s it was built from', (_, actorId) => {
    expect(ActorId.ofMachine(actorId.machineId, feature)).toStrictEqual(actorId)
  })

  it.each([
    ['feature', undefined],
    ['ticket-01', '01'],
    ['ticket-add-login', 'add-login'],
  ])('reads the ticket of the past machine id %s', (machineId, expected) => {
    expect(ActorId.ofMachine(machineId, feature)?.ticket).toBe(expected)
  })

  it.each(['runStep', 'feature-01', 'ticket', 'ticket-', 'ticket-Not Kebab'])(
    'reads no id from %j, which neither a feature nor a ticket runs under',
    (machineId) => {
      expect(ActorId.ofMachine(machineId, feature)).toBeUndefined()
    },
  )
})

describe("an id's names, for a reader that does not know the feature's name", () => {
  it.each([
    {
      actor: 'the feature',
      of: undefined,
      names: { name: 'feature', label: 'the feature', machineId: 'feature', key: 'feature plan #2' },
    },
    {
      actor: 'a ticket',
      of: ticket,
      names: { name: '01', label: 'ticket 01', machineId: 'ticket-01', key: '01 plan #2' },
    },
  ])('are those of the id of $actor', ({ of, names }) => {
    expect({
      name: ActorId.nameOf(of),
      label: ActorId.labelOf(of),
      machineId: ActorId.machineIdOf(of),
      key: ActorId.attemptKeyOf({ ticket: of, step: 'plan', attempt: 2 }),
    }).toEqual(names)
  })

  it.each([
    ['feature', undefined],
    ['ticket-01', '01'],
    ['runStep', undefined],
    ['ticket-', ''],
    ['ticket-Not Kebab', 'Not Kebab'],
  ])("reads from the machine's id %j the ticket %j, unchecked as past traces were read", (machineId, expected) => {
    expect(ActorId.ticketOfMachine(machineId)).toBe(expected)
  })
})
