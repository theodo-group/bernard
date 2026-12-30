import { useTranslation } from 'react-i18next'
import { type Language, languageOf } from './languages.ts'

export function useCurrentLanguage(): Language {
  return languageOf(useTranslation().i18n.resolvedLanguage)
}
