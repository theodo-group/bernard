import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { branchNamingOf } from '@bernard/contracts/config/branch-naming'
import { StepId } from '@bernard/contracts/ids'
import { id } from '@bernard/testing/ids'
import { describe, expect, it } from 'vitest'
import { git } from '#cli-test/helpers/machine/git.ts'
import {
  began,
  featureStep,
  localRunner,
  otherCheckout,
  project,
  remoteOf,
  worktree,
} from '#cli-test/helpers/projects/local-project.ts'

describe.concurrent('the feature’s worktree and branch', () => {
  it('runs a feature step in a worktree on the feature’s branch, from the base branch, and leaves the checkout alone', async () => {
    const root = project()
    git(root, 'switch', '-q', '-c', 'wip')
    const runner = await localRunner(root).ready

    await runner.run(featureStep())

    const where = worktree(root)
    expect(git(where, 'branch', '--show-current')).toBe('feat/invoices')
    expect(git(where, 'rev-parse', 'HEAD')).toBe(git(root, 'rev-parse', 'main'))
    expect(readFileSync(join(where, 'plan.where'), 'utf8').trim()).toBe(git(where, 'rev-parse', '--show-toplevel'))
    expect(git(root, 'branch', '--show-current')).toBe('wip')
    expect(existsSync(join(root, 'plan.where'))).toBe(false)
  })

  it('names the feature’s branch with the slug its first passed step returns, and pushes it with the step’s documents', async () => {
    const root = project()
    const runner = await localRunner(root).ready
    await runner.run(featureStep())
    writeFileSync(join(worktree(root), 'plan.md'), 'the plan\n')
    mkdirSync(join(worktree(root), 'docs/features/invoices'), { recursive: true })
    writeFileSync(join(worktree(root), 'docs/features/invoices/plan.md'), 'the plan\n')

    await runner.publishDocuments(id.FEATURE, {
      kind: 'result',
      step: StepId.parse('plan'),
      attempt: 1,
      outcome: { result: 'passed', decisions: [], slug: 'expense-reports' },
    })

    expect(git(worktree(root), 'branch', '--show-current')).toBe('feat/invoices-expense-reports')
    expect(git(remoteOf(root), 'show', 'feat/invoices-expense-reports:docs/features/invoices/plan.md')).toBe('the plan')
    // Only the feature's folder is published: the step's other leftovers stay uncommitted.
    expect(git(worktree(root), 'status', '--porcelain', '--', 'plan.md')).toBe('?? plan.md')
    expect(await runner.featureSlug(id.FEATURE)).toBe('expense-reports')
  })

  it('publishes the documents of a step with a write scope, and names the branch, with the line of its scope check', async () => {
    const root = project()
    const runner = await localRunner(root).ready
    const outcome = { result: 'passed' as const, decisions: [], slug: 'expense-reports' }
    await runner.run(featureStep())
    mkdirSync(join(worktree(root), 'docs/features/invoices'), { recursive: true })
    writeFileSync(join(worktree(root), 'docs/features/invoices/plan.md'), 'the plan\n')

    await runner.publishDocuments(id.FEATURE, { kind: 'scope', step: StepId.parse('plan'), attempt: 1, outcome })

    expect(git(worktree(root), 'branch', '--show-current')).toBe('feat/invoices-expense-reports')
    expect(git(remoteOf(root), 'show', 'feat/invoices-expense-reports:docs/features/invoices/plan.md')).toBe('the plan')
  })

  it('commits no record with the documents, whatever the feature’s folder holds', async () => {
    const root = project()
    const runner = await localRunner(root).ready
    await runner.run(featureStep())
    mkdirSync(join(worktree(root), 'docs/features/invoices/.pipeline/feature/plan-1'), { recursive: true })
    writeFileSync(join(worktree(root), 'docs/features/invoices/.pipeline/feature/plan-1/handoff.json'), '{}\n')
    writeFileSync(join(worktree(root), 'docs/features/invoices/plan.md'), 'the plan\n')

    await runner.publishDocuments(id.FEATURE, {
      kind: 'result',
      step: StepId.parse('plan'),
      attempt: 1,
      outcome: { result: 'passed', decisions: [] },
    })

    expect(git(worktree(root), 'ls-tree', '-r', '--name-only', 'HEAD', '--', 'docs/features/invoices')).toBe(
      'docs/features/invoices/plan.md',
    )
    expect(git(worktree(root), 'status', '--porcelain', '--', 'docs')).toBe('')
  })

  it('adds no commit when a second line publishes documents already published', async () => {
    const root = project()
    const runner = await localRunner(root).ready
    const outcome = { result: 'passed' as const, decisions: [], slug: 'expense-reports' }
    await runner.run(featureStep())
    mkdirSync(join(worktree(root), 'docs/features/invoices'), { recursive: true })
    writeFileSync(join(worktree(root), 'docs/features/invoices/plan.md'), 'the plan\n')
    await runner.publishDocuments(id.FEATURE, { kind: 'result', step: StepId.parse('plan'), attempt: 1, outcome })
    const branch = 'feat/invoices-expense-reports'
    const commits = git(remoteOf(root), 'rev-list', '--count', branch)

    await runner.publishDocuments(id.FEATURE, { kind: 'scope', step: StepId.parse('plan'), attempt: 1, outcome })

    expect(git(remoteOf(root), 'rev-list', '--count', branch)).toBe(commits)
  })

  it('brings the feature’s worktree back on the branch a step named, for a run that starts again', async () => {
    const root = project()
    const runner = await localRunner(root).ready
    await began(runner, { feature: id.FEATURE })
    await runner.publishDocuments(id.FEATURE, {
      kind: 'result',
      step: StepId.parse('plan'),
      attempt: 1,
      outcome: { result: 'passed', decisions: [], slug: 'expense-reports' },
    })
    git(root, 'worktree', 'remove', '--force', worktree(root))

    const again = await localRunner(root).ready

    expect(await again.featureSlug(id.FEATURE)).toBe('expense-reports')
    expect(git(worktree(root), 'branch', '--show-current')).toBe('feat/invoices-expense-reports')
    expect(git(root, 'branch', '--list', 'feat/invoices')).toBe('')
  })

  it('brings the feature’s worktree back on the named branch another checkout pushed since', async () => {
    const root = project()
    const other = otherCheckout(root)
    const first = await localRunner(root).ready
    await began(first, { feature: id.FEATURE })
    await first.publishDocuments(id.FEATURE, {
      kind: 'result',
      step: StepId.parse('plan'),
      attempt: 1,
      outcome: { result: 'passed', decisions: [], slug: 'add-vat' },
    })

    const runner = await localRunner(other).ready

    expect(await runner.featureSlug(id.FEATURE)).toBe('add-vat')
    expect(git(worktree(other), 'rev-parse', 'HEAD')).toBe(git(root, 'rev-parse', 'feat/invoices-add-vat'))
    expect(git(worktree(other), 'rev-parse', '--abbrev-ref', '@{u}')).toBe('origin/feat/invoices-add-vat')
  })

  it('finds the named branch another checkout pushed by the glob of the configured template', async () => {
    const naming = branchNamingOf({ feature: 'feature/{feature}_{slug}', ticket: 'feature/{feature}.{ticket}' })
    const root = project()
    const other = otherCheckout(root)
    const first = await localRunner(root, { naming }).ready
    await began(first, { feature: id.FEATURE, naming })
    await first.publishDocuments(id.FEATURE, {
      kind: 'result',
      step: StepId.parse('plan'),
      attempt: 1,
      outcome: { result: 'passed', decisions: [], slug: 'add-vat' },
    })

    const runner = await localRunner(other, { naming }).ready

    expect(await runner.featureSlug(id.FEATURE)).toBe('add-vat')
    expect(git(worktree(other), 'rev-parse', '--abbrev-ref', '@{u}')).toBe('origin/feature/invoices_add-vat')
    expect(git(remoteOf(root), 'branch', '--list')).not.toContain('feat/')
  })

  it('brings a resumed run’s feature worktree back on the branch the glob of the configured template finds', async () => {
    const naming = branchNamingOf({ feature: 'feature/{feature}_{slug}', ticket: 'feature/{feature}.{ticket}' })
    const root = project()
    const first = await localRunner(root, { naming }).ready
    await began(first, { feature: id.FEATURE, naming })
    await first.publishDocuments(id.FEATURE, {
      kind: 'result',
      step: StepId.parse('plan'),
      attempt: 1,
      outcome: { result: 'passed', decisions: [], slug: 'add-vat' },
    })

    git(root, 'worktree', 'remove', '--force', worktree(root))

    const resumed = await localRunner(root, { naming }).ready

    expect(await resumed.featureSlug(id.FEATURE)).toBe('add-vat')
    expect(git(worktree(root), 'branch', '--show-current')).toBe('feature/invoices_add-vat')
    expect(git(root, 'branch', '--list', 'feat/*')).toBe('')
  })

  it('starts a feature on its own branch beside those of the features numbered after it', async () => {
    const root = project()
    git(root, 'branch', 'feat/invoices-2')
    git(root, 'branch', 'feat/invoices-3')
    const { ready } = localRunner(root)

    await began(await ready, { feature: id.FEATURE })

    expect(git(worktree(root), 'branch', '--show-current')).toBe('feat/invoices')
  })

  it('refuses to pick between several named branches of a feature', async () => {
    const root = project()
    git(root, 'branch', 'feat/invoices-one')
    git(root, 'branch', 'feat/invoices-two')
    const runner = await localRunner(root).ready

    await expect(runner.featureSlug(id.FEATURE)).rejects.toThrow(/several branches for feature invoices/)
  })
})
