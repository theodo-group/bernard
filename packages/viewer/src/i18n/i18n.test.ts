import { describe, expect, it } from 'vitest'
import { i18n } from './i18n.ts'
import enCatalogue from './locales/en.json' with { type: 'json' }
import frCatalogue from './locales/fr.json' with { type: 'json' }

const en = i18n.getFixedT('en')
const fr = i18n.getFixedT('fr')

describe('the catalogues of the viewer', () => {
  it('counts runs on the home page with the singular for one and the plural above', () => {
    expect(en('home.recent.runs', { count: 1 })).toBe('1 run')
    expect(en('home.recent.runs', { count: 2 })).toBe('2 runs')
    expect(fr('home.recent.runs', { count: 1 })).toBe('1 run')
    expect(fr('home.recent.runs', { count: 2 })).toBe('2 runs')
  })

  it('holds each plural form of a home count its language asks for: one and other, and many in French', () => {
    const forms = (texts: object) => Object.keys(texts).filter((key) => key.startsWith('runs_'))
    expect(forms(enCatalogue.home.recent)).toEqual(['runs_one', 'runs_other'])
    expect(forms(frCatalogue.home.recent)).toEqual(['runs_one', 'runs_many', 'runs_other'])
    expect(fr('home.recent.runs', { count: 1_000_000 })).toBe('1000000 runs')
  })

  it('shows the French of a home text with the French catalogue and its English with the English one', () => {
    expect(fr('home.filter.noMatch')).toBe('Aucun run pour ce filtre.')
    expect(en('home.filter.noMatch')).toBe('No run matches this filter.')
  })

  it('fills a variable of a text in either language', () => {
    expect(en('newRun.recorded.heading', { feature: 'invoices' })).toBe('invoices already has a record')
    expect(fr('newRun.recorded.heading', { feature: 'invoices' })).toBe('invoices a déjà un record')
  })

  it('types a key the English catalogue lacks as an error', () => {
    // @ts-expect-error: no such key in en.json
    expect(en('home.absent')).toBe('home.absent')
  })
})
