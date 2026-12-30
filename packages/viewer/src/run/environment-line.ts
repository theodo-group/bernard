import type { RunSummary } from '@bernard/telemetry/runs/summary'
import { i18n } from '#viewer/src/i18n/i18n.ts'
import type { Language } from '#viewer/src/i18n/languages.ts'

const ACTIONS = {
  create: 'home.environment.actions.create',
  start: 'home.environment.actions.start',
  restart: 'home.environment.actions.restart',
  update: 'home.environment.actions.update',
  stop: 'home.environment.actions.stop',
} as const

function environmentLine(environment: NonNullable<RunSummary['environment']>, language: Language): string {
  const { where, action, waited, error } = environment
  const t = i18n.getFixedT(language)
  if (error !== undefined) {
    return t('home.environment.failed', { where })
  }
  if (action === 'wait') {
    const minutes = new Intl.NumberFormat(language, { minimumFractionDigits: 1, maximumFractionDigits: 1 })
    return t('home.environment.waiting', { where, minutes: minutes.format(waited ?? 0) })
  }
  const known = Object.entries(ACTIONS).find(([id]) => id === action)?.[1]
  return t('home.environment.action', { where, action: known === undefined ? action : t(known) })
}

export function runEnvironmentLine(
  run: Pick<RunSummary, 'status' | 'environment'>,
  language: Language,
): string | undefined {
  return run.status === 'preparing' && run.environment ? environmentLine(run.environment, language) : undefined
}
