import { useEffect } from 'react'
import { useTranslation } from 'react-i18next'
import { useCurrentLanguage } from './current-language.ts'
import { LANGUAGE_KEY } from './i18n.ts'
import type { Language } from './languages.ts'

export function useLanguage(): { language: Language; setLanguage: (language: Language) => void } {
  const { i18n } = useTranslation()
  const language = useCurrentLanguage()
  useEffect(() => {
    document.documentElement.lang = language
  }, [language])
  const setLanguage = (picked: Language) => {
    try {
      localStorage.setItem(LANGUAGE_KEY, picked)
    } catch {}
    void i18n.changeLanguage(picked)
  }
  return { language, setLanguage }
}
