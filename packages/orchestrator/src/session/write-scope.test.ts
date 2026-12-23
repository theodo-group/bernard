import { StepId } from '@bernard/contracts/ids'
import { fakeWorkingCopy } from '@bernard/testing/doubles'
import { anOutcome, aStepRequest } from '@bernard/testing/step'
import { describe, expect, it } from 'vitest'
import { liveSessions } from './live-sessions.ts'
import { checkScope, inScope, literalGlob, OUT_OF_SCOPE_WRITE, runSession } from './write-scope.ts'

describe('the literal glob of a path', () => {
  it.each([
    ['docs/what!.md', 'docs/whatX.md'],
    ['!draft.md', 'draft.md'],
    ['app/[id]/page.tsx', 'app/i/page.tsx'],
    ['a*b?.md', 'aXbY.md'],
    ['x{1}(2)+@.md', 'x1(2)+@.md'],
    ['docs/a\\b.md', 'docs/a/b.md'],
  ])('matches %s and not %s', (path, other) => {
    expect(inScope(path, literalGlob(path))).toBe(true)
    expect(inScope(other, literalGlob(path))).toBe(false)
  })

  it('matches any one character in place of a backslash, which no glob can hold', () => {
    expect(inScope('docs/aXb.md', literalGlob('docs/a\\b.md'))).toBe(true)
  })

  it.each(['a\nb.md', 'a\u001b[2Kb.md', 'a\u202eb.md', 'a\u{e0041}b.md'])(
    'matches %j with no character a reader cannot see',
    (path) => {
      expect(inScope(path, literalGlob(path))).toBe(true)
      expect(literalGlob(path)).not.toMatch(/[\p{Cc}\p{Cf}]/u)
    },
  )
})

describe('the checkpoint of a scoped session', () => {
  it('runs on the checkpoint of its request, and keeps it as its own', async () => {
    const { workingCopy, checkpoints } = fakeWorkingCopy({})
    const request = aStepRequest({ writeScope: [], checkpoint: 'shared' })

    const ran = await runSession(request, {
      run: async () => ({ outcome: anOutcome() }),
      workingCopy,
      sessions: liveSessions(),
      rejoin: false,
    })

    expect(checkpoints).toEqual(['review--validate (given)'])
    expect(ran.outcome.scopeCheck).toEqual({ checkpoint: 'shared' })
  })

  it('asks the working copy for the checkpoint saved when it started when it rejoins, and checks against it', async () => {
    const { workingCopy } = fakeWorkingCopy({})
    const asked: unknown[] = []
    const request = aStepRequest({ writeScope: [], checkpoint: 'shared' })

    const ran = await runSession(request, {
      run: async () => ({ outcome: anOutcome() }),
      workingCopy: {
        ...workingCopy,
        checkpoint: async (_request, options) => {
          asked.push(options)
          return 'saved'
        },
      },
      sessions: liveSessions(),
      rejoin: true,
    })

    expect(asked).toEqual([{ rejoin: true, given: 'shared' }])
    expect(ran.outcome.scopeCheck).toEqual({ checkpoint: 'saved' })
  })

  it('takes its own checkpoint when its request holds none', async () => {
    const { workingCopy, checkpoints } = fakeWorkingCopy({})

    await runSession(aStepRequest({ writeScope: [] }), {
      run: async () => ({ outcome: anOutcome() }),
      workingCopy,
      sessions: liveSessions(),
      rejoin: false,
    })

    expect(checkpoints).toEqual(['review--validate'])
  })
})

describe('the scope check of a lane', () => {
  const lane = aStepRequest({ writeScope: ['notes/**'], siblingScopes: ['reports/**'] })
  const session = { outcome: anOutcome(), checkpoint: 'start' }

  it('fails with a write outside every scope that the check of a sibling restored in the same quiet spell', async () => {
    const { workingCopy, restored } = fakeWorkingCopy({})
    const sessions = liveSessions()
    const strays = await sessions.quiet(lane)
    strays.set('src/tmp.ts', StepId.parse('validate'))

    const verdict = await checkScope(lane, {
      workingCopy,
      sessions,
      session,
      verifyCheckpoint: false,
      signal: new AbortController().signal,
    })

    expect(verdict).toMatchObject({ result: 'failed', failureClass: OUT_OF_SCOPE_WRITE, restored: [] })
    expect(restored).toEqual([])
  })

  it('restores nothing while a session of the same working copy runs', async () => {
    const { workingCopy, restored } = fakeWorkingCopy({ [lane.ref.step]: [['src/tmp.ts'], ['src/tmp.ts']] })
    const sessions = liveSessions()
    let end = () => {}
    const sibling = sessions.live(
      aStepRequest({ writeScope: ['reports/**'] }),
      () =>
        new Promise<void>((resolve) => {
          end = resolve
        }),
    )

    const verdict = checkScope(lane, {
      workingCopy,
      sessions,
      session,
      verifyCheckpoint: false,
      signal: new AbortController().signal,
    })
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(restored).toEqual([])
    end()
    await sibling

    expect(await verdict).toMatchObject({ result: 'failed', restored: ['src/tmp.ts'] })
  })

  it('restores the files of a crashed session only once no other session of the working copy runs', async () => {
    const { workingCopy, restored } = fakeWorkingCopy({ [lane.ref.step]: [['src/tmp.ts'], ['src/tmp.ts']] })
    const sessions = liveSessions()
    let end = () => {}
    const sibling = sessions.live(
      aStepRequest({ writeScope: ['reports/**'] }),
      () =>
        new Promise<void>((resolve) => {
          end = resolve
        }),
    )

    const crashed = runSession(lane, {
      run: async () => {
        throw new Error('the session crashed')
      },
      workingCopy,
      sessions,
      rejoin: false,
    })
    const settled = crashed.catch(() => {})
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(restored).toEqual([])
    end()
    await sibling

    await expect(crashed).rejects.toThrow('the session crashed')
    await settled
    expect(restored).toEqual([['src/tmp.ts']])
  })

  it('says the patch was not saved, not that the restore failed, when a crashed session’s files are put back', async () => {
    const { workingCopy, restored } = fakeWorkingCopy({ [lane.ref.step]: [['src/tmp.ts']] })

    const crashed = runSession(lane, {
      run: async () => {
        throw new Error('the session crashed')
      },
      workingCopy: {
        ...workingCopy,
        saveOutside: async () => {
          throw new Error('disk full')
        },
      },
      sessions: liveSessions(),
      rejoin: false,
    })

    await expect(crashed).rejects.toThrow(
      /^the session crashed; the files outside the write scope were restored, but saving their patch failed, so the changes are lost: disk full$/,
    )
    expect(restored).toEqual([['src/tmp.ts']])
  })
})
