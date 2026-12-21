import { describe, expect, it } from 'vitest'
import type { FoundAdvisory } from './advisory.ts'
import { vulnerabilitiesOf } from './vulnerabilities.ts'

const anAdvisory = (name: string, override: Partial<FoundAdvisory> = {}): FoundAdvisory => ({
  package: name,
  severity: 'high',
  title: `A flaw in ${name}`,
  url: 'https://advisories.test/1',
  fix: `${name} 2.0.0`,
  broughtBy: [name],
  lockfile: 'pnpm-lock.yaml',
  ...override,
})

describe('the vulnerabilities worth a ticket', () => {
  it('are every critical and high advisory, with the moderate ones of the same dependency', () => {
    const critical = anAdvisory('zod', { severity: 'critical' })
    const high = anAdvisory('lodash')
    const beside = anAdvisory('lodash', { severity: 'moderate' })
    const elsewhere = anAdvisory('minimist', { severity: 'moderate' })
    expect(vulnerabilitiesOf([critical, high, beside, elsewhere]).toFix).toEqual([critical, high, beside])
  })

  it('are the moderate ones of one direct dependency when nothing is worse', () => {
    const indirect = anAdvisory('minimist', { severity: 'moderate', broughtBy: ['mkdirp'] })
    const direct = anAdvisory('lodash', { severity: 'moderate' })
    expect(vulnerabilitiesOf([indirect, direct]).toFix).toEqual([direct])
  })

  it('leave low advisories out', () => {
    expect(vulnerabilitiesOf([anAdvisory('lodash', { severity: 'low' })])).toEqual({ toFix: [], withoutFix: [] })
  })

  it('tell apart an advisory no version fixes', () => {
    const stuck = anAdvisory('lodash', { fix: undefined })
    expect(vulnerabilitiesOf([stuck])).toEqual({ toFix: [], withoutFix: [stuck] })
  })
})
