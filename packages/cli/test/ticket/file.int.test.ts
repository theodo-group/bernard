import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { ActorRef } from '@bernard/contracts/actor-ref'
import { FeatureName, TicketId } from '@bernard/contracts/ids'
import { id } from '@bernard/testing/ids'
import { describe, expect, it } from 'vitest'
import { featureStep, localRunner, project, worktree } from '#cli-test/helpers/projects/local-project.ts'

describe.concurrent('the file of a ticket', { timeout: 60_000 }, () => {
  async function featureWith(files: Record<string, string>) {
    const root = project()
    const runner = await localRunner(root).ready
    await runner.run(featureStep())
    const folder = join(worktree(root), 'docs/features/invoices/tickets')
    mkdirSync(folder, { recursive: true })
    for (const [name, text] of Object.entries(files)) {
      writeFileSync(join(folder, name), text)
    }
    return runner
  }

  it('is read by its id, as it is', async () => {
    const runner = await featureWith({ '01.md': '# First\n\n- [ ] one\n' })

    expect(await runner.readTicketFile(ActorRef.forTicket(id.FEATURE, id.FIRST_TICKET))).toBe('# First\n\n- [ ] one\n')
  })

  it('is read by its id followed by its slug', async () => {
    const runner = await featureWith({ '01-first-slice.md': 'the first\n', '02-second-slice.md': 'the second\n' })

    expect(await runner.readTicketFile(ActorRef.forTicket(id.FEATURE, id.FIRST_TICKET))).toBe('the first\n')
    expect(await runner.readTicketFile(ActorRef.forTicket(id.FEATURE, TicketId.parse('02')))).toBe('the second\n')
  })

  it('prefers `<ticket>.md` to `<ticket>-*.md`', async () => {
    const runner = await featureWith({ '01.md': 'plain\n', '01-slug.md': 'slugged\n' })

    expect(await runner.readTicketFile(ActorRef.forTicket(id.FEATURE, id.FIRST_TICKET))).toBe('plain\n')
  })

  it('is undefined when the feature holds no file for the ticket', async () => {
    const runner = await featureWith({ '02-other.md': 'the other\n' })

    expect(await runner.readTicketFile(ActorRef.forTicket(id.FEATURE, id.FIRST_TICKET))).toBeUndefined()
  })

  it('is undefined when the files of the feature cannot be read', async () => {
    const runner = await featureWith({ '01.md': 'the first\n' })

    expect(
      await runner.readTicketFile(ActorRef.forTicket(FeatureName.parse('never-ran'), id.FIRST_TICKET)),
    ).toBeUndefined()
  })
})
