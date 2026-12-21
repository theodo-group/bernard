import { FeatureName } from '@bernard/contracts/ids'
import { describe, expect, it } from 'vitest'
import { featureOptions, oldFeatureLabel } from './feature-label.ts'

const payroll = FeatureName.parse('payroll-export')
const invoices = FeatureName.parse('invoice-export')

const labelOf = (row: Parameters<typeof featureOptions>[0][number]) => featureOptions([row], undefined)[0]?.label

describe('the use case labels on the project page', () => {
  it('labels a use case with its tracker key and its title', () => {
    expect(labelOf({ feature: payroll, trackerKey: 'PAY-14', title: 'Export the payroll' })).toBe(
      'PAY-14 Export the payroll',
    )
  })

  it('labels a use case with its tracker key alone when its issue has no title', () => {
    expect(labelOf({ feature: payroll, trackerKey: 'PAY-14' })).toBe('PAY-14')
  })

  it('labels a use case with no tracker issue by its feature name', () => {
    expect(labelOf({ feature: payroll, title: 'Export the payroll' })).toBe('payroll-export')
  })

  it('names an old feature by its title, else its slug, else its feature name', () => {
    const old = { feature: payroll, past: { slug: 'monthly-export', upstreamSteps: 1 } }
    expect(oldFeatureLabel({ ...old, title: 'Export the payroll', trackerKey: 'PAY-14' })).toEqual({
      name: 'Export the payroll',
      id: 'PAY-14',
    })
    expect(oldFeatureLabel(old)).toEqual({
      name: 'Monthly export',
      id: 'payroll-export',
    })
    expect(oldFeatureLabel({ feature: payroll, past: { upstreamSteps: 1 } })).toEqual({
      name: 'payroll-export',
      id: undefined,
    })
  })

  it('offers each use case the page shows as a filter, by its label', () => {
    expect(
      featureOptions(
        [{ feature: payroll, trackerKey: 'PAY-14', title: 'Export the payroll' }, { feature: invoices }],
        undefined,
      ),
    ).toEqual([
      { feature: 'payroll-export', label: 'PAY-14 Export the payroll' },
      { feature: 'invoice-export', label: 'invoice-export' },
    ])
  })

  it('keeps offering the chosen use case when the other filters leave it out', () => {
    expect(featureOptions([{ feature: invoices }], 'payroll-export')).toEqual([
      { feature: 'invoice-export', label: 'invoice-export' },
      { feature: 'payroll-export', label: 'payroll-export' },
    ])
  })
})
