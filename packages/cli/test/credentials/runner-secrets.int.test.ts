import { execFileSync } from 'node:child_process'
import { appendFileSync, mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { ActorId } from '@bernard/contracts/actor-id'
import { FeatureName, HandoffName, StepId } from '@bernard/contracts/ids'
import { AttemptRef } from '@bernard/contracts/step/attempt-ref'
import { id } from '@bernard/testing/ids'
import { expect, it, vi } from 'vitest'
import { outcome } from '#cli-test/helpers/fakes/driver.ts'
import { AWS_KEY, GITHUB_SECRET, SECRET } from '#cli-test/helpers/fakes/secrets.ts'
import { git } from '#cli-test/helpers/machine/git.ts'
import { BRANCH, coder, describeSecrets, local, resultLine } from '#cli-test/helpers/suites/secrets-fixtures.ts'

const feature = FeatureName.parse('demo')
const DIR = 'docs/features/demo/.pipeline/01/implement-1'

for (const [name, make] of [
  ['local', local],
  ['Coder', coder],
] as const) {
  describeSecrets(name, () => {
    it('writes the handoff of a step with the secrets replaced by their markers, for the files of its attempt', async () => {
      const fixture = make()
      const runner = await fixture.runner(() => {})
      await runner.run({
        ref: new AttemptRef(ActorId.forTicket(feature, id.FIRST_TICKET), {
          step: id.defaultStep('implement'),
          attempt: 1,
        }),
        prompt: { params: {} },
        subagents: [],
        handoff: HandoffName.parse('implement'),
        maxSilence: 3_600_000,
        branch: BRANCH,
        baseBranch: id.MAIN_BRANCH,
        handoffDir: DIR,
      })

      const packed = await runner.packFiles(ActorId.forTicket(feature, id.FIRST_TICKET), DIR)

      const handoff = execFileSync('bash', ['-c', `base64 -d | tar -xO -- '${DIR}/handoff.json'`], {
        input: packed,
        encoding: 'utf8',
      })
      expect(handoff).toContain('[REDACTED:DEMO_SECRET]')
      expect(handoff).toContain('[REDACTED:github-key]')
      expect(handoff).not.toContain(SECRET)
      expect(handoff).not.toContain(GITHUB_SECRET)
    })

    it('refuses a slug that holds a secret, and names no branch after it', async () => {
      const fixture = make()
      const onFatal = vi.fn()
      const runner = await fixture.runner(onFatal)
      await runner.readyWorkingCopy({ actorId: new ActorId(feature), baseBranch: id.MAIN_BRANCH })
      const before = git(fixture.featureWork(), 'rev-parse', 'HEAD')

      const failure = await runner
        .publishDocuments(feature, {
          ...resultLine,
          step: StepId.parse('plan'),
          outcome: { ...outcome, slug: SECRET },
        })
        .catch((error: Error) => error)

      expect(failure).toBeInstanceOf(Error)
      const message = failure instanceof Error ? failure.message : ''
      expect(message).toContain('[branch name]')
      expect(message).toContain('DEMO_SECRET')
      expect(message).not.toContain(SECRET)
      expect(onFatal).toHaveBeenCalledWith(failure)
      expect(git(fixture.featureWork(), 'rev-parse', 'HEAD')).toBe(before)
      expect(fixture.branches()).not.toContain(SECRET)
    })

    it('refuses a secret in the feature folder, naming its file and rule, and commits nothing', async () => {
      const fixture = make()
      const onFatal = vi.fn()
      const runner = await fixture.runner(onFatal)
      await runner.readyWorkingCopy({ actorId: new ActorId(feature), baseBranch: id.MAIN_BRANCH })
      const work = fixture.featureWork()
      const before = git(work, 'rev-parse', 'HEAD')
      mkdirSync(join(work, 'docs/features/demo'), { recursive: true })
      writeFileSync(join(work, 'docs/features/demo/spec.md'), `the key is ${AWS_KEY}\n`)

      const failure = await runner
        .publishDocuments(feature, { ...resultLine, step: id.defaultStep('spec') })
        .catch((error: Error) => error)

      expect(failure instanceof Error ? failure.message : '').toContain('docs/features/demo/spec.md')
      expect(failure instanceof Error ? failure.message : '').toContain('aws-access-key')
      expect(onFatal).toHaveBeenCalledWith(failure)
      expect(git(work, 'rev-parse', 'HEAD')).toBe(before)
      expect(git(work, 'diff', '--cached', '--name-only')).toBe('')
    })

    it('commits only the documents of the feature, not a file a session staged outside them', async () => {
      const fixture = make()
      const runner = await fixture.runner(() => {})
      await runner.readyWorkingCopy({ actorId: new ActorId(feature), baseBranch: id.MAIN_BRANCH })
      const work = fixture.featureWork()
      mkdirSync(join(work, 'docs/features/demo'), { recursive: true })
      writeFileSync(join(work, 'docs/features/demo/spec.md'), 'the spec\n')
      writeFileSync(join(work, 'staged.txt'), 'work in progress\n')
      git(work, 'add', 'staged.txt')

      await runner.publishDocuments(feature, { ...resultLine, step: id.defaultStep('spec') })

      expect(git(work, 'show', '--name-only', '--format=', 'HEAD')).toBe('docs/features/demo/spec.md')
      expect(git(work, 'diff', '--cached', '--name-only')).toBe('staged.txt')
    })

    it('scans only the lines the documents add: a secret an older version committed does not block them', async () => {
      const fixture = make()
      const runner = await fixture.runner(() => {})
      await runner.readyWorkingCopy({ actorId: new ActorId(feature), baseBranch: id.MAIN_BRANCH })
      const work = fixture.featureWork()
      const file = join(work, 'docs/features/demo/spec.md')
      mkdirSync(join(file, '..'), { recursive: true })
      writeFileSync(file, `the key is ${AWS_KEY}\n`)
      git(work, 'add', '-A')
      git(work, 'commit', '-q', '-m', 'an older version missed it')
      appendFileSync(file, 'a clean line\n')

      await runner.publishDocuments(feature, { ...resultLine, step: id.defaultStep('spec') })

      expect(git(work, 'log', '-1', '--format=%s')).toContain('spec #1')
      expect(git(work, 'diff', '--name-only', 'HEAD~1', 'HEAD')).toBe('docs/features/demo/spec.md')
    })
  })
}
