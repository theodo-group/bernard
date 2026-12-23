import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { ActorId } from '@bernard/contracts/actor-id'
import { DEFAULT_BRANCH_NAMING } from '@bernard/contracts/config/branch-naming'
import { BranchName, HandoffName, TicketId } from '@bernard/contracts/ids'
import type { HarnessDriver } from '@bernard/orchestrator/ports'
import { id } from '@bernard/testing/ids'
import { anAttemptRef } from '@bernard/testing/step'
import { describe, expect, it } from 'vitest'
import { git } from '#cli-test/helpers/machine/git.ts'
import {
  began,
  driver,
  featureStep,
  localRunner,
  machine,
  project,
  step,
  worktree,
} from '#cli-test/helpers/projects/local-project.ts'

describe.concurrent('a ticket’s worktree', { timeout: 60_000 }, () => {
  it('runs a ticket step in a worktree on the ticket’s branch, from the base branch', async () => {
    const root = project()
    const runner = await localRunner(root).ready

    const { outcome } = await runner.run(step())

    const where = worktree(root, id.FIRST_TICKET)
    expect(outcome).toEqual({ result: 'passed', decisions: [] })
    expect(git(where, 'branch', '--show-current')).toBe('ticket/invoices-01')
    expect(git(where, 'rev-parse', 'HEAD')).toBe(git(root, 'rev-parse', 'main'))
    expect(readFileSync(join(where, 'implement.where'), 'utf8').trim()).toBe(git(where, 'rev-parse', '--show-toplevel'))
    expect(readFileSync(join(where, 'implement.env'), 'utf8')).toBe('from the driver')
  })

  it('gives the session the bernard the checkout installed in .factory/, which a worktree has not', async () => {
    const root = project()
    mkdirSync(join(root, '.factory/node_modules/.bin'), { recursive: true })
    writeFileSync(join(root, '.factory/node_modules/.bin/bernard'), '#!/bin/sh\necho "the project\'s bernard"\n', {
      mode: 0o755,
    })
    const session: HarnessDriver = {
      ...driver,
      model: () => undefined,
      command: () => [
        'sh',
        '-c',
        `bernard > bernard.out && echo '{"outcome":{"result":"passed","decisions":[]},"handoff":{"summary":"done"}}'`,
      ],
    }
    const runner = await localRunner(root, { session }).ready

    await runner.run(step())

    expect(readFileSync(join(worktree(root, id.FIRST_TICKET), 'bernard.out'), 'utf8')).toBe("the project's bernard\n")
  })

  it('refuses to start a ticket when the remote cannot be reached, rather than from a branch that may be stale', async () => {
    const root = project()
    const runner = await localRunner(root).ready
    git(root, 'remote', 'set-url', 'origin', join(root, 'unreachable'))

    await expect(runner.run(step())).rejects.toThrow(/the fetch of ticket\/invoices-01 failed/)
    expect(existsSync(worktree(root, id.FIRST_TICKET))).toBe(false)
  })

  it('starts a ticket from the local base branch when the remote has no such branch', async () => {
    const root = project()
    git(root, 'branch', 'stacked', 'main')
    const runner = await localRunner(root).ready

    await runner.run(step({ baseBranch: BranchName.parse('stacked') }))

    expect(git(worktree(root, id.FIRST_TICKET), 'rev-parse', 'HEAD')).toBe(git(root, 'rev-parse', 'stacked'))
  })

  it('brings back a ticket’s branch that only the remote has, rather than cut a new one', async () => {
    const root = project()
    git(root, 'switch', '-q', '-c', 'ticket/invoices-01')
    git(root, 'commit', '-q', '--allow-empty', '-m', 'work of another checkout')
    const pushed = git(root, 'rev-parse', 'HEAD')
    git(root, 'push', '-q', 'origin', 'ticket/invoices-01')
    git(root, 'switch', '-q', 'main')
    git(root, 'branch', '-q', '-D', 'ticket/invoices-01')
    const runner = await localRunner(root).ready

    await runner.run(step())

    const where = worktree(root, id.FIRST_TICKET)
    expect(git(where, 'rev-parse', 'HEAD')).toBe(pushed)
    expect(git(where, 'rev-parse', '--abbrev-ref', '@{upstream}')).toBe('origin/ticket/invoices-01')
  })

  it('keeps the factory’s own variables, such as a tracker’s token, out of the session', async () => {
    const root = project()
    const runner = await localRunner(root, { env: { ...machine, BERNARD_SECRET: 'the tracker’s token' } }).ready

    await runner.run(step())

    expect(readFileSync(join(worktree(root, id.FIRST_TICKET), 'implement.secret'), 'utf8')).toBe('')
  })

  it('gives the session the variables the forge’s tool signs in with, for `bernard pull-request`', async () => {
    const root = project()
    // A session that writes the GitHub token it was given, then answers `passed`.
    const session: HarnessDriver = {
      ...driver,
      model: () => undefined,
      command: () => [
        'sh',
        '-c',
        `printf '%s' "\${GH_TOKEN:-}" > forge.token && echo '{"outcome":{"result":"passed","decisions":[]},"handoff":{"summary":"done"}}'`,
      ],
    }
    const runner = await localRunner(root, { session, env: { ...machine, GH_TOKEN: 'the developer’s token' } }).ready

    await runner.run(step())

    expect(readFileSync(join(worktree(root, id.FIRST_TICKET), 'forge.token'), 'utf8')).toBe('the developer’s token')
  })

  it('keeps the factory’s own variables out of the setup a resumed run runs again, in a worktree a session wrote to', async () => {
    const root = project()
    // The factory's process holds the token, as it holds JIRA_API_TOKEN.
    const env = { ...machine, BERNARD_SECRET: 'the tracker’s token' }
    // The setup runs the worktree's own install script, which a session may have written.
    const setup = { setup: '[ ! -f install.sh ] || sh install.sh' }
    await (await localRunner(root, { worktree: setup, env }).ready).run(step())
    writeFileSync(
      join(worktree(root, id.FIRST_TICKET), 'install.sh'),
      `printf "%s" "\${BERNARD_SECRET:-}" > install.saw\n`,
    )

    await (await localRunner(root, { worktree: setup, env }).ready).run(
      step({
        ref: anAttemptRef({ step: id.defaultStep('validate') }),
        prompt: { params: {} },
        subagents: [],
        handoff: HandoffName.parse('validate'),
      }),
    )

    expect(readFileSync(join(worktree(root, id.FIRST_TICKET), 'install.saw'), 'utf8')).toBe('')
  })

  it('starts a stacked ticket’s branch from the branch of the ticket it stacks on', async () => {
    const root = project()
    const runner = await localRunner(root).ready
    await began(runner, { actorId: ActorId.forTicket(id.FEATURE, id.FIRST_TICKET) })
    git(worktree(root, id.FIRST_TICKET), 'commit', '-q', '--allow-empty', '-m', 'work')

    await runner.run(
      step({
        ref: anAttemptRef({
          actorId: ActorId.forTicket(id.FEATURE, id.SECOND_TICKET),
          step: id.defaultStep('implement'),
        }),
        baseBranch: BranchName.parse('ticket/invoices-01'),
      }),
    )

    expect(git(worktree(root, id.SECOND_TICKET), 'rev-parse', 'HEAD')).toBe(
      git(root, 'rev-parse', 'ticket/invoices-01'),
    )
    expect(git(root, 'rev-parse', 'ticket/invoices-01')).not.toBe(git(root, 'rev-parse', 'main'))
  })

  it('gives a ticket cut from the base branch the feature’s plan and tickets, untracked and without its record', async () => {
    const root = project()
    const runner = await localRunner(root).ready
    await runner.run(featureStep())
    const feature = worktree(root)
    const folder = join(feature, 'docs/features/invoices')
    mkdirSync(join(folder, 'tickets'), { recursive: true })
    mkdirSync(join(folder, '.pipeline'), { recursive: true })
    writeFileSync(join(folder, 'plan.md'), 'the plan\n')
    writeFileSync(join(folder, 'tickets/01-first.md'), 'the ticket\n')
    writeFileSync(join(folder, '.pipeline/log.jsonl'), '{}\n')
    git(feature, 'add', '-A')
    git(feature, 'commit', '-q', '-m', 'plan')

    await runner.run(step({ featureBranch: DEFAULT_BRANCH_NAMING.featureBranch(id.FEATURE) }))
    await runner.run(step({ featureBranch: DEFAULT_BRANCH_NAMING.featureBranch(id.FEATURE) }))

    const where = worktree(root, id.FIRST_TICKET)
    expect(readFileSync(join(where, 'docs/features/invoices/tickets/01-first.md'), 'utf8')).toBe('the ticket\n')
    expect(existsSync(join(where, 'docs/features/invoices/.pipeline'))).toBe(false)
    expect(git(where, 'status', '--porcelain')).not.toContain('docs/')
    expect(git(where, 'rev-parse', 'HEAD')).toBe(git(root, 'rev-parse', 'main'))
  })

  it('gives a ticket the feature’s documents whatever their names, and its git ignores them only', async () => {
    const names = ['a plan.md', 'été.md', '[1]*?.md', ':-"note\\.md', 'two\nlines.md', 'a\n*\nb.md', 'plan ']
    const root = project()
    const runner = await localRunner(root).ready
    await runner.run(featureStep())
    const folder = join(worktree(root), 'docs/features/invoices')
    mkdirSync(join(folder, '.pipeline'), { recursive: true })
    for (const name of names) {
      writeFileSync(join(folder, name), 'the document\n')
      writeFileSync(join(folder, '.pipeline', name), '{}\n')
    }
    git(worktree(root), 'add', '-A', '-f')
    git(worktree(root), 'commit', '-q', '-m', 'plan')

    await runner.run(step({ featureBranch: DEFAULT_BRANCH_NAMING.featureBranch(id.FEATURE) }))

    const where = worktree(root, id.FIRST_TICKET)
    const copied = join(where, 'docs/features/invoices')
    expect(readdirSync(copied).toSorted()).toEqual(names.toSorted())
    writeFileSync(join(copied, 'written by the ticket.md'), 'new\n')
    expect(git(where, 'status', '--porcelain', '-uall', '--', 'docs')).toBe(
      '?? "docs/features/invoices/written by the ticket.md"',
    )
  })

  it('runs tickets in parallel, each in its own worktree', async () => {
    const root = project()
    const runner = await localRunner(root).ready

    await Promise.all(
      ['02', '03', '04'].map((ticket) =>
        runner.run(
          step({
            ref: anAttemptRef({
              actorId: ActorId.forTicket(id.FEATURE, TicketId.parse(ticket)),
              step: id.defaultStep('implement'),
            }),
          }),
        ),
      ),
    )

    for (const ticket of ['02', '03', '04'].map((id) => TicketId.parse(id))) {
      expect(git(worktree(root, ticket), 'branch', '--show-current')).toBe(`ticket/invoices-${ticket}`)
      expect(existsSync(join(worktree(root, ticket), 'implement.where'))).toBe(true)
    }
  })
})
