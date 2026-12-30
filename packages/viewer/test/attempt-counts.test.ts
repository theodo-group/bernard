import { describe, expect, it } from 'vitest'
import { i18n } from '#viewer/src/i18n/i18n.ts'
import enCatalogue from '#viewer/src/i18n/locales/en.json' with { type: 'json' }
import frCatalogue from '#viewer/src/i18n/locales/fr.json' with { type: 'json' }

const en = i18n.getFixedT('en')
const fr = i18n.getFixedT('fr')

describe('the counts of the attempt drawer', () => {
  it('counts a reviewer’s findings with the singular for one and the plural above, in both languages', () => {
    const of = { severity: 'major', speciality: 'Tests' }
    expect(en('attempt.review.findings', { count: 1, ...of })).toBe('1 major finding from Tests')
    expect(en('attempt.review.findings', { count: 2, ...of })).toBe('2 major findings from Tests')
    expect(fr('attempt.review.findings', { count: 1, ...of })).toBe('1 finding major de Tests')
    expect(fr('attempt.review.findings', { count: 2, ...of })).toBe('2 findings major de Tests')
  })

  it('counts the findings left out of a tooltip in both languages', () => {
    expect(en('attempt.review.more', { count: 1 })).toBe('+1 more, in the Handoff tab')
    expect(fr('attempt.review.more', { count: 1 })).toBe('+1 autre, dans l’onglet Handoff')
    expect(fr('attempt.review.more', { count: 4 })).toBe('+4 autres, dans l’onglet Handoff')
  })

  it('counts the files a reviewer covered out of all, in both languages', () => {
    expect(en('attempt.review.files', { reviewed: 0, count: 1 })).toBe('0/1 file')
    expect(en('attempt.review.files', { reviewed: 14, count: 16 })).toBe('14/16 files')
    expect(fr('attempt.review.files', { reviewed: 0, count: 1 })).toBe('0/1 fichier')
    expect(fr('attempt.review.files', { reviewed: 14, count: 16 })).toBe('14/16 fichiers')
  })

  it('counts the lines a log filter keeps out of all, in both languages', () => {
    expect(en('attempt.log.shown', { count: 1, total: 8 })).toBe('1 line of 8')
    expect(en('attempt.log.shown', { count: 3, total: 8 })).toBe('3 lines of 8')
    expect(fr('attempt.log.shown', { count: 1, total: 8 })).toBe('1 ligne sur 8')
    expect(fr('attempt.log.shown', { count: 3, total: 8 })).toBe('3 lignes sur 8')
  })

  it('words the lines and characters of the show-all button with their plural forms, in both languages', () => {
    const showAll = (t: typeof en, { lines, characters }: { lines: number; characters: number }) =>
      t('attempt.log.showAll', {
        lines: t('attempt.log.lines', { count: lines }),
        characters: t('attempt.log.characters', { count: characters }),
      })
    expect(showAll(en, { lines: 1, characters: 1600 })).toBe('Show all (1 line, 1600 characters)')
    expect(showAll(en, { lines: 40, characters: 1 })).toBe('Show all (40 lines, 1 character)')
    expect(showAll(fr, { lines: 1, characters: 1600 })).toBe('Afficher tout (1 ligne, 1600 caractères)')
    expect(showAll(fr, { lines: 40, characters: 1 })).toBe('Afficher tout (40 lignes, 1 caractère)')
  })

  it('counts the items and fields of a folded part of a handoff, in both languages', () => {
    expect(en('attempt.handoff.items', { count: 1 })).toBe('1 item')
    expect(en('attempt.handoff.fields', { count: 3 })).toBe('3 fields')
    expect(fr('attempt.handoff.items', { count: 2 })).toBe('2 éléments')
    expect(fr('attempt.handoff.fields', { count: 1 })).toBe('1 champ')
    expect(en('attempt.handoff.itemNoun', { count: 2 })).toBe('items')
    expect(fr('attempt.handoff.itemNoun', { count: 1 })).toBe('élément')
  })

  it('holds each plural form of every attempt count its language asks for: one and other, and many in French', () => {
    function flat(texts: object, path: string): string[] {
      return Object.entries(texts).flatMap(([key, value]) =>
        typeof value === 'object' ? flat(value, `${path}.${key}`) : [`${path}.${key}`],
      )
    }
    const bases = flat(enCatalogue.attempt, 'attempt')
      .filter((key) => key.endsWith('_one'))
      .map((key) => key.slice(0, -'_one'.length))
    expect(bases.length).toBeGreaterThanOrEqual(9)
    for (const base of bases) {
      expect(flat(enCatalogue.attempt, 'attempt').filter((key) => key.startsWith(`${base}_`))).toEqual([
        `${base}_one`,
        `${base}_other`,
      ])
      expect(flat(frCatalogue.attempt, 'attempt').filter((key) => key.startsWith(`${base}_`))).toEqual([
        `${base}_one`,
        `${base}_many`,
        `${base}_other`,
      ])
    }
  })

  it('words a count of a million findings with the French many form', () => {
    expect(fr('attempt.review.findings', { count: 1_000_000, severity: 'nit', speciality: 'Tests' })).toBe(
      '1000000 findings nit de Tests',
    )
  })
})
