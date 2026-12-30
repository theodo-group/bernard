import { describe, expect, it } from 'vitest'
import { ActorId } from '#contracts/actor-id.ts'
import { FeatureName, StepId, TicketId } from '#contracts/ids.ts'
import { AttemptRef } from './attempt-ref.ts'

const feature = FeatureName.parse('invoices')
const ticket = TicketId.parse('01')
const implement = { step: StepId.parse('implement'), attempt: 3 }

const namesOf = ({ folder, label, key }: AttemptRef) => ({ folder, label, key })

describe('the ref of an attempt', () => {
  it.each([
    { of: 'a ticket', actorId: ActorId.forTicket(feature, ticket), key: '01 implement #3' },
    { of: 'the feature', actorId: new ActorId(feature), key: 'feature implement #3' },
  ])('names the folder, the label and the key of an attempt of $of', ({ actorId, key }) => {
    expect(namesOf(new AttemptRef(actorId, implement))).toEqual({ folder: 'implement-3', label: 'implement #3', key })
  })

  it('holds the step and the number alone of a line that carries more', () => {
    const line = { ...implement, kind: 'crash', error: 'killed' }

    expect({ ...new AttemptRef(new ActorId(feature), line) }).toEqual({ actorId: new ActorId(feature), ...implement })
  })
})

describe("an attempt's names, for a reader that does not know the feature's name", () => {
  it.each([
    ['a ticket', ticket],
    ['the feature', undefined],
  ])('are those of the ref of an attempt of %s', (_, of) => {
    const ref = new AttemptRef(ActorId.of(feature, of), implement)

    expect({
      folder: AttemptRef.folderOf(implement),
      label: AttemptRef.labelOf(implement),
      key: AttemptRef.keyOf({ ticket: of, ...implement }),
    }).toEqual(namesOf(ref))
  })
})

describe('an attempt read back from the name of its folder', () => {
  it.each(['implement', 'merge--describe', 'review-2'])('is the attempt of the step %j it was built from', (name) => {
    const attempt = { step: StepId.parse(name), attempt: 12 }

    expect(AttemptRef.parseFolder(AttemptRef.folderOf(attempt))).toEqual(attempt)
  })

  it.each(['log.jsonl', 'implement', '-1', 'implement-', 'Not Kebab-1'])('is none for %j', (folder) => {
    expect(AttemptRef.parseFolder(folder)).toBeUndefined()
  })
})
