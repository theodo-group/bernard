import { type Language, SOURCE, supported } from './languages.ts'

const primary = (tag: string) => tag.split('-')[0]?.toLowerCase() ?? ''

export function detectLanguage(preferred: readonly string[], stored: string | null): Language {
  return supported(stored) ?? preferred.map((tag) => supported(primary(tag))).find((id) => id !== undefined) ?? SOURCE
}
