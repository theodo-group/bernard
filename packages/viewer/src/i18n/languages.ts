import en from './locales/en.json' with { type: 'json' }
import fr from './locales/fr.json' with { type: 'json' }

export type Catalogue = typeof en

export const LANGUAGES = [
  { id: 'en', name: 'English', catalogue: en },
  { id: 'fr', name: 'Français', catalogue: fr },
] as const

export type Language = (typeof LANGUAGES)[number]['id']

export const SOURCE: Language = 'en'

export const SUPPORTED: readonly Language[] = LANGUAGES.map(({ id }) => id)

export function supported(id: string | null): Language | undefined {
  return SUPPORTED.find((language) => language === id)
}

export function languageOf(id: string | undefined): Language {
  return supported(id ?? null) ?? SOURCE
}
