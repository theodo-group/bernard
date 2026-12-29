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

export const supported = (id: string | null): Language | undefined => SUPPORTED.find((language) => language === id)

export const languageOf = (id: string | undefined): Language => supported(id ?? null) ?? SOURCE
