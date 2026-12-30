import { describe, expect, it } from 'vitest'
import { i18n } from '#viewer/src/i18n/i18n.ts'

const en = i18n.getFixedT('en')
const fr = i18n.getFixedT('fr')

describe('the counts of the project page', () => {
  it('counts the features, attempts and tickets of the summary in the singular for one and the plural above', () => {
    const summary = (t: typeof en, count: number) =>
      t('project.summary', {
        features: t('project.counts.features', { count }),
        attempts: t('project.counts.attempts', { count }),
        tickets: t('project.counts.tickets', { done: count, count }),
      })
    expect(summary(en, 1)).toBe('1 feature · 1 attempt · 1 / 1 ticket delivered')
    expect(summary(en, 2)).toBe('2 features · 2 attempts · 2 / 2 tickets delivered')
    expect(summary(fr, 1)).toBe('1 fonctionnalité · 1 tentative · 1 / 1 ticket livré')
    expect(summary(fr, 2)).toBe('2 fonctionnalités · 2 tentatives · 2 / 2 tickets livrés')
  })

  it('counts zero in the plural in English and in the singular in French', () => {
    expect(en('project.counts.attempts', { count: 0 })).toBe('0 attempts')
    expect(fr('project.counts.attempts', { count: 0 })).toBe('0 tentative')
  })

  it('counts a million in the French many form, its thousands grouped as French groups them', () => {
    expect(fr('project.counts.attempts', { count: 1_000_000 })).toBe('1 000 000 tentatives')
    expect(en('project.counts.attempts', { count: 1_000_000 })).toBe('1,000,000 attempts')
  })

  it('says how many features are left out, in the singular for one', () => {
    expect(en('project.features.skipped', { count: 1 })).toBe('1 feature left out: their records could not be read')
    expect(en('project.features.skipped', { count: 3 })).toBe('3 features left out: their records could not be read')
    expect(fr('project.features.skipped', { count: 1 })).toBe(
      '1 fonctionnalité écartée : son historique n’a pas pu être lu',
    )
    expect(fr('project.features.skipped', { count: 3 })).toBe(
      '3 fonctionnalités écartées : leurs historiques n’ont pas pu être lus',
    )
  })

  it('counts the human interventions of the totals in the singular for one', () => {
    expect(en('project.totals.interventions.detail', { percent: '8%', count: 1 })).toBe(
      '8% of the features needed a human, 1 intervention',
    )
    expect(fr('project.totals.interventions.detail', { percent: '8 %', count: 2 })).toBe(
      '8 % des fonctionnalités ont demandé un humain, 2 interventions',
    )
  })

  it('counts the runs that recorded no usage, in the singular for one', () => {
    const usage = { aiCredits: '80.00 AIC', input: '570k tok', output: '120k tok' }
    expect(en('project.totals.cost.detailUnrecorded', { ...usage, count: 1 })).toBe(
      '80.00 AIC · 570k tok in, 120k tok out · 1 run recorded no usage',
    )
    expect(fr('project.totals.cost.detailUnrecorded', { ...usage, count: 12 })).toBe(
      '80.00 AIC · 570k tok en entrée, 120k tok en sortie · 12 runs n’ont enregistré aucun usage',
    )
  })

  it('counts the runs of the mean time, all timed or a part of them', () => {
    expect(en('project.totals.meanTime.detail', { count: 1, total: '4 min 00' })).toBe('Over 1 run, 4 min 00 in total')
    expect(en('project.totals.meanTime.detailTimed', { timed: 68, count: 80, total: '4 h 50' })).toBe(
      'Over the 68 timed of 80 runs, 4 h 50 in total',
    )
    expect(fr('project.totals.meanTime.detailTimed', { timed: 68, count: 80, total: '4 h 50' })).toBe(
      'Sur les 68 chronométrés de 80 runs, 4 h 50 au total',
    )
  })

  it('names the runs of a step of the pipeline flow in the singular for one', () => {
    expect([1, 12].map((count) => en('project.flow.runs', { count }))).toEqual(['run', 'runs'])
    expect([1, 12].map((count) => fr('project.flow.runs', { count }))).toEqual(['run', 'runs'])
  })
})
