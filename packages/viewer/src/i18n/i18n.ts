import i18next from 'i18next'
import { initReactI18next } from 'react-i18next'
import { detectLanguage } from './detect.ts'
import { type Catalogue, LANGUAGES, SOURCE, SUPPORTED } from './languages.ts'

declare module 'i18next' {
  interface CustomTypeOptions {
    resources: { translation: Catalogue }
    returnNull: false
  }
}

export const LANGUAGE_KEY = 'language'

function storedLanguage(): string | null {
  try {
    return localStorage.getItem(LANGUAGE_KEY)
  } catch {
    return null
  }
}

void i18next.use(initReactI18next).init({
  resources: Object.fromEntries(LANGUAGES.map(({ id, catalogue }) => [id, { translation: catalogue }])),
  lng: detectLanguage('document' in globalThis ? navigator.languages : [], storedLanguage()),
  supportedLngs: SUPPORTED,
  fallbackLng: SOURCE,
  interpolation: { escapeValue: false },
  returnNull: false,
  initAsync: false,
})

export const i18n = i18next
