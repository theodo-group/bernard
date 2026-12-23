import { describe, expect, it } from 'vitest'
import { identityOfRunStart, RunIdentitySchema } from './run-identity.ts'

const at = '2026-11-19T10:00:00.000Z'
const line = (fields: object) =>
  JSON.stringify({ at, type: 'run.start', feature: '118', pipelineName: 'default', ...fields })

describe('the identity of a run v0.1.0 or v0.1.1 traced, which kept no run.json', () => {
  it('is its feature and its start, from its run.start line, with no pid', () => {
    expect(identityOfRunStart(['{"at":', line({})])).toEqual({ feature: '118', command: 'run', pid: 0, startedAt: at })
  })

  it('is a resume when its run.start line says it resumed', () => {
    expect(identityOfRunStart([line({ resumed: true })])).toMatchObject({ command: 'resume' })
  })

  it('is unknown when the trace holds no run.start line', () => {
    expect(identityOfRunStart([JSON.stringify({ at, type: 'run.pipeline', pipelineName: 'default' })])).toBeUndefined()
  })
})

describe('the identity of a run in its run.json', () => {
  const identity = { feature: '118', command: 'run', pid: 4242, startedAt: at }

  it('names who started the run', () => {
    expect(RunIdentitySchema.parse({ ...identity, startedBy: 'Alice' })).toEqual({ ...identity, startedBy: 'Alice' })
  })

  it('names no one in a run.json written before runs kept who started them', () => {
    expect(RunIdentitySchema.parse(identity)).toStrictEqual(identity)
  })

  it('refuses an empty name of who started the run', () => {
    expect(RunIdentitySchema.safeParse({ ...identity, startedBy: '' }).success).toBe(false)
  })
})
