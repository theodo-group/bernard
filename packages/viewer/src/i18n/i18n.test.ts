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

  it('counts decisions by each language’s plural rule: zero takes the plural in English and the singular in French', () => {
    expect([0, 1, 2].map((count) => en('decisions.count', { count }))).toEqual([
      '0 decisions',
      '1 decision',
      '2 decisions',
    ])
    expect([0, 1, 2, 1_000_000].map((count) => fr('decisions.count', { count }))).toEqual([
      '0 décision',
      '1 décision',
      '2 décisions',
      '1000000 décisions',
    ])
  })

  it('holds each plural form of the decision count its language asks for', () => {
    const forms = (texts: object) => Object.keys(texts).filter((key) => key.startsWith('count_'))
    expect(forms(enCatalogue.decisions)).toEqual(['count_one', 'count_other'])
    expect(forms(frCatalogue.decisions)).toEqual(['count_one', 'count_many', 'count_other'])
  })

  it('shows the French of a home text with the French catalogue and its English with the English one', () => {
    expect(fr('home.filter.noMatch')).toBe('Aucun run pour ce filtre.')
    expect(en('home.filter.noMatch')).toBe('No run matches this filter.')
  })

  it('fills a variable of a text in either language', () => {
    expect(en('newRun.recorded.heading', { feature: 'invoices' })).toBe('invoices already has a record')
    expect(fr('newRun.recorded.heading', { feature: 'invoices' })).toBe('invoices a déjà un record')
  })

  it('counts a ticket’s sessions on the feature page with the singular for one and the plural above', () => {
    expect(en('feature.graph.sessions', { count: 1 })).toBe('1 session')
    expect(en('feature.graph.sessions', { count: 2 })).toBe('2 sessions')
    expect(fr('feature.graph.sessions', { count: 1 })).toBe('1 session')
    expect(fr('feature.graph.sessions', { count: 2 })).toBe('2 sessions')
    expect(fr('feature.graph.sessions', { count: 1_000_000 })).toBe('1000000 sessions')
  })

  it('counts the detours a ticket did not take, singular in French for one', () => {
    expect(en('feature.graph.untaken', { count: 1 })).toBe('+1 not taken')
    expect(en('feature.graph.untaken', { count: 3 })).toBe('+3 not taken')
    expect(fr('feature.graph.untaken', { count: 1 })).toBe('+1 non emprunté')
    expect(fr('feature.graph.untaken', { count: 3 })).toBe('+3 non empruntés')
    expect(fr('feature.graph.untaken', { count: 1_000_000 })).toBe('+1000000 non empruntés')
  })

  it('words a step’s last attempt, and the count of its attempts when there are several, in either language', () => {
    const fields = { step: 'implement', attempt: 2, status: 'failed' }
    expect(en('feature.graph.attempt', { ...fields, status: 'passed' })).toBe('implement: attempt #2, passed')
    expect(en('feature.graph.attempts', { ...fields, count: 2 })).toBe('implement: attempt #2, failed (2 attempts)')
    expect(fr('feature.graph.attempt', { ...fields, status: 'passé' })).toBe('implement : tentative #2, passé')
    expect(fr('feature.graph.attempts', { ...fields, status: 'échoué', count: 2 })).toBe(
      'implement : tentative #2, échoué (2 tentatives)',
    )
    expect(fr('feature.graph.attempts', { ...fields, status: 'échoué', count: 1_000_000 })).toBe(
      'implement : tentative #2, échoué (1000000 tentatives)',
    )
  })

  it('counts the successful attempts of a slow step’s baseline, singular for one', () => {
    const fields = { median: '5 min 00', p90: '6 min 52' }
    expect(en('common.slow.baseline', { ...fields, count: 1 })).toBe(
      'median 5 min 00 · p90 6 min 52 · 1 successful attempt',
    )
    expect(en('common.slow.baseline', { ...fields, count: 7 })).toBe(
      'median 5 min 00 · p90 6 min 52 · 7 successful attempts',
    )
    expect(fr('common.slow.baseline', { ...fields, count: 1 })).toBe(
      'médiane 5 min 00 · p90 6 min 52 · 1 tentative réussie',
    )
    expect(fr('common.slow.baseline', { ...fields, count: 7 })).toBe(
      'médiane 5 min 00 · p90 6 min 52 · 7 tentatives réussies',
    )
  })

  it('holds each plural form of a feature page count its language asks for: one and other, and many in French', () => {
    const forms = (texts: object, base: string) => Object.keys(texts).filter((key) => key.startsWith(`${base}_`))
    for (const base of ['sessions', 'untaken', 'attempts']) {
      expect(forms(enCatalogue.feature.graph, base)).toEqual([`${base}_one`, `${base}_other`])
      expect(forms(frCatalogue.feature.graph, base)).toEqual([`${base}_one`, `${base}_many`, `${base}_other`])
    }
    expect(forms(enCatalogue.common.slow, 'baseline')).toEqual(['baseline_one', 'baseline_other'])
    expect(forms(frCatalogue.common.slow, 'baseline')).toEqual(['baseline_one', 'baseline_many', 'baseline_other'])
  })

  it('types a key the English catalogue lacks as an error', () => {
    // @ts-expect-error: no such key in en.json
    expect(en('home.absent')).toBe('home.absent')
  })
})
