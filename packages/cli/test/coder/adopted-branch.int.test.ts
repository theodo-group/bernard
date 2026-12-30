import { execFileSync } from 'node:child_process'
import { join } from 'node:path'
import { DEFAULT_BRANCH_NAMING } from '@bernard/contracts/config/branch-naming'
import { FeatureName } from '@bernard/contracts/ids'
import { tempFolder } from '@bernard/testing/temp-folder'
import { expect, it } from 'vitest'
import { adoptFeatureBranch } from '#cli/adapters/coder/workspace-branch.ts'
import { git } from '#cli-test/helpers/machine/git.ts'
import { initRepo, pushToNewRemote } from '#cli-test/helpers/projects/git-project.ts'

it.each([
  { title: 'stays off the branches of the features numbered after it', pushed: ['2', '3'], on: 'feat/nightly' },
  { title: 'takes its named branch beside them', pushed: ['2', 'add-vat'], on: 'feat/nightly-add-vat' },
])('the workspace of a feature $title', ({ pushed, on }) => {
  const root = tempFolder('bernard-adopted-')
  const cwd = join(root, 'project')
  initRepo(cwd, { 'README.md': 'Acme' })
  pushToNewRemote(cwd, join(root, 'origin.git'))
  for (const slug of pushed) {
    git(cwd, 'push', '-q', 'origin', `HEAD:refs/heads/feat/nightly-${slug}`)
  }
  git(cwd, 'checkout', '-q', '-b', 'feat/nightly')

  const script = adoptFeatureBranch(DEFAULT_BRANCH_NAMING, FeatureName.parse('nightly'))
  execFileSync('bash', ['-c', `set -euo pipefail\n${script}`], { cwd })

  expect(git(cwd, 'branch', '--show-current').trim()).toBe(on)
})
