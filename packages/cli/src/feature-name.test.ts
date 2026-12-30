import { FeatureName } from '@bernard/contracts/ids'
import { tempFolder } from '@bernard/testing/temp-folder'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { generatedFeature, reserveName } from './feature-name.ts'

const at = (iso: string) => () => new Date(iso)

const takenOf = (names: string[]) => {
  const asked: string[] = []
  const taken = async (feature: FeatureName) => {
    asked.push(feature)
    return names.includes(feature)
  }
  return { taken, asked }
}

afterEach(() => {
  vi.unstubAllEnvs()
})

describe('the feature name a generated pipeline gives', () => {
  it('is the pipeline and the UTC date when that name is free', async () => {
    const { taken } = takenOf([])

    expect(await generatedFeature('maintenance', { now: at('2026-12-16T09:30:00Z'), taken })).toBe(
      'maintenance-2026-12-16',
    )
  })

  it('keeps the UTC date just before midnight UTC, where the local date is already the next day', async () => {
    vi.stubEnv('TZ', 'Pacific/Kiritimati')
    const { taken } = takenOf([])

    expect(await generatedFeature('optimise', { now: at('2026-12-16T23:59:30Z'), taken })).toBe('optimise-2026-12-16')
  })

  it('keeps the UTC date just after midnight UTC, where the local date is still the day before', async () => {
    vi.stubEnv('TZ', 'America/Los_Angeles')
    const { taken } = takenOf([])

    expect(await generatedFeature('optimise', { now: at('2026-12-17T00:00:30Z'), taken })).toBe('optimise-2026-12-17')
  })

  it('takes -2 when the name of the day is taken', async () => {
    const { taken } = takenOf(['maintenance-2026-12-16'])

    expect(await generatedFeature('maintenance', { now: at('2026-12-16T09:30:00Z'), taken })).toBe(
      'maintenance-2026-12-16-2',
    )
  })

  it('takes -3 when the name of the day and -2 are taken, asking for each in order', async () => {
    const { taken, asked } = takenOf(['maintenance-2026-12-16', 'maintenance-2026-12-16-2'])

    expect(await generatedFeature('maintenance', { now: at('2026-12-16T09:30:00Z'), taken })).toBe(
      'maintenance-2026-12-16-3',
    )
    expect(asked).toEqual(['maintenance-2026-12-16', 'maintenance-2026-12-16-2', 'maintenance-2026-12-16-3'])
  })
})

describe('the reservation of a generated name', () => {
  it('is refused while a launch holds the name, and given again once it is released', () => {
    const root = tempFolder('bernard-names-')
    const at = { root, scratch: 'tmp/factory' }
    const name = FeatureName.parse('dry-run-2026-12-30')

    const release = reserveName(at, name)

    expect(reserveName(at, name)).toBeUndefined()
    release?.()
    expect(reserveName(at, name)).toBeDefined()
  })
})
