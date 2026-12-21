import { describe, expect, it } from 'vitest'
import { slowOf } from './slow.ts'

const baseline = { p90Ms: 600_000 }

describe('whether a live attempt runs slow', () => {
  it('says nothing at or below the p90', () => {
    expect(slowOf({ elapsedMs: 600_000, baseline })).toBeUndefined()
    expect(slowOf({ elapsedMs: 1_000, baseline })).toBeUndefined()
  })

  it('warns past the p90', () => {
    expect(slowOf({ elapsedMs: 600_001, baseline })).toBe('warn')
    expect(slowOf({ elapsedMs: 1_200_000, baseline })).toBe('warn')
  })

  it('alarms past twice the p90', () => {
    expect(slowOf({ elapsedMs: 1_200_001, baseline })).toBe('alarm')
  })

  it('says nothing with no baseline', () => {
    expect(slowOf({ elapsedMs: 99_999_999, baseline: undefined })).toBeUndefined()
  })
})
