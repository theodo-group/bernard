import { TicketId } from '@bernard/contracts/ids'
import { describe, expect, it } from 'vitest'
import { doneToast } from './done-toast.ts'

describe('the toast of a done run', () => {
  it('reads as an ending with no tickets when the run had no ticket', () => {
    expect(doneToast([])).toEqual({ title: 'Feature terminée', description: 'Aucun ticket à livrer.' })
  })

  it('reads as a delivery when the run had tickets', () => {
    expect(doneToast([{ id: TicketId.parse('01'), dependsOn: [] }])).toEqual({
      title: 'Feature livrée',
      description: 'Chaque ticket a sa pull request.',
    })
  })
})
