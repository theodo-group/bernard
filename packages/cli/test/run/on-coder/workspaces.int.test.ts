import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { ActorId } from '@bernard/contracts/actor-id'
import { TicketId } from '@bernard/contracts/ids'
import { id } from '@bernard/testing/ids'
import { describe, expect, it } from 'vitest'
import { began, fake } from '#cli-test/helpers/fakes/coder-checkout.ts'

const DIR = 'docs/features/invoices/.pipeline/01/implement-1'

describe.concurrent('a ticket’s workspace readied ahead', () => {
  it('starts the stopped workspace once, and the files of an attempt packed next find it ready', async () => {
    const { root, runner } = fake()
    const actorId = ActorId.forTicket(id.FEATURE, id.FIRST_TICKET)
    await began(runner(), ActorId.forTicket(id.FEATURE, id.FIRST_TICKET))
    writeFileSync(join(root, 'stopped.invoices-01'), '')
    const resumed = runner()

    await resumed.readyWorkingCopy({ actorId })
    const startedByReadying = readFileSync(join(root, 'started'), 'utf8')
    writeFileSync(join(root, 'stopped.invoices-01'), '')
    await resumed.packFiles(actorId, DIR)

    expect(startedByReadying).toBe('invoices-01\n')
    expect(readFileSync(join(root, 'started'), 'utf8')).toBe('invoices-01\n')
  }, 60_000)
})

describe.concurrent('a parked ticket’s workspace', () => {
  it('is stopped, and the next packing of the ticket’s files starts it again', async () => {
    const { root, runner } = fake()
    const actorId = ActorId.forTicket(id.FEATURE, id.FIRST_TICKET)
    const coder = runner()
    await began(coder, ActorId.forTicket(id.FEATURE, id.FIRST_TICKET))
    await coder.park(ActorId.forTicket(id.FEATURE, id.FIRST_TICKET))
    const stoppedThen = existsSync(join(root, 'stopped.invoices-01'))
    await coder.packFiles(actorId, DIR)

    expect(stoppedThen).toBe(true)
    expect(readFileSync(join(root, 'started'), 'utf8')).toBe('invoices-01\n')
    expect(existsSync(join(root, 'stopped.invoices-01'))).toBe(false)
  }, 60_000)

  it('is stopped once, and a ticket with no workspace stops nothing', async () => {
    const { root, runner } = fake()
    const coder = runner()
    await began(coder, ActorId.forTicket(id.FEATURE, id.FIRST_TICKET))

    await coder.park(ActorId.forTicket(id.FEATURE, id.FIRST_TICKET))
    await coder.park(ActorId.forTicket(id.FEATURE, id.FIRST_TICKET))
    await coder.park(ActorId.forTicket(id.FEATURE, TicketId.parse('02')))

    expect(readFileSync(join(root, 'stops'), 'utf8')).toBe('invoices-01\n')
  }, 60_000)
})
