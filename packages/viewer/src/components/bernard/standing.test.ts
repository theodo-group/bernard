import { describe, expect, it } from 'vitest'
import { type ProgressStep, standingAt } from './standing.ts'

const DONE = { name: 'done', tone: 'success', current: false } satisfies ProgressStep
const RUNNING = { name: 'running', tone: 'accent', current: true } satisfies ProgressStep
const ASKING = { name: 'asking', tone: 'warning', current: false } satisfies ProgressStep
const FAILED = { name: 'failed', tone: 'danger', current: false } satisfies ProgressStep
const TODO = { name: 'todo', tone: undefined, current: false } satisfies ProgressStep

describe('where Bernard stands on a run’s progress', () => {
  it('stands at the step under way', () => {
    expect(standingAt({ of: 'steps', steps: [DONE, RUNNING, TODO] })).toBe(RUNNING)
  })

  it('stands at the ticket that waits for a human, even while another one runs', () => {
    expect(standingAt({ of: 'tickets', steps: [RUNNING, ASKING] })).toBe(ASKING)
  })

  it('stands at the failure when nothing runs', () => {
    expect(standingAt({ of: 'steps', steps: [DONE, FAILED, TODO] })).toBe(FAILED)
  })

  it('stands nowhere once all is done', () => {
    expect(standingAt({ of: 'tickets', steps: [DONE, DONE] })).toBeUndefined()
    expect(standingAt({ of: 'steps', steps: [DONE, DONE] })).toBeUndefined()
  })

  it('stands nowhere before the first step', () => {
    expect(standingAt({ of: 'tickets', steps: [TODO] })).toBeUndefined()
  })
})
