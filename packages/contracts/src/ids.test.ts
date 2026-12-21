import { describe, expect, it } from 'vitest'
import { FeatureName } from './ids.ts'

describe('a feature name', () => {
  it.each(['invoices', '309', 'PROJ-123', 'a..b'])('accepts %s', (name) => {
    expect(FeatureName.parse(name)).toBe(name)
  })

  it.each(['', '../../../../src', '/etc', 'a/../../b', 'a\\b', '.', '..'])('refuses %j, no single folder', (name) => {
    expect(FeatureName.safeParse(name).success).toBe(false)
  })
})
