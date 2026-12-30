import type { ActorSummary } from '@bernard/telemetry/runs/summary'
import { i18n } from '#viewer/src/i18n/i18n.ts'
import type { Language } from '#viewer/src/i18n/languages.ts'

const secondsBetween = (from: string, to: number) => Math.max(0, Math.round((to - new Date(from).getTime()) / 1000))

const DAY = 86_400

const twoDigits = (value: number) => String(value).padStart(2, '0')

const formats = new Map<Language, Format>()

export function formatFor(language: Language): Format {
  const cached = formats.get(language)
  if (cached) {
    return cached
  }
  const built = buildFormat(language)
  formats.set(language, built)
  return built
}

function buildFormat(language: Language) {
  const t = i18n.getFixedT(language)
  const fixed = (digits: number) =>
    new Intl.NumberFormat(language, { minimumFractionDigits: digits, maximumFractionDigits: digits })
  const oneDecimal = fixed(1)
  const twoDecimals = fixed(2)
  const integer = new Intl.NumberFormat(language, { maximumFractionDigits: 0 })
  const compact = new Intl.NumberFormat(language, { notation: 'compact' })
  const dollars = new Intl.NumberFormat(language, {
    style: 'currency',
    currency: 'USD',
    currencyDisplay: 'narrowSymbol',
  })
  const time = new Intl.DateTimeFormat(language, { timeStyle: 'medium', hourCycle: 'h23' })
  const dateOnly = new Intl.DateTimeFormat(language, { dateStyle: 'short' })
  const minute = new Intl.DateTimeFormat(language, { timeStyle: 'short' })
  const dateTime = new Intl.DateTimeFormat(language, { dateStyle: 'short', timeStyle: 'short' })

  const elapsed = (seconds: number) => {
    if (seconds < 60) {
      return t('common.units.seconds', { seconds })
    }
    if (seconds < 3600) {
      return t('common.units.minutesSeconds', { minutes: Math.floor(seconds / 60), seconds: twoDigits(seconds % 60) })
    }
    if (seconds < DAY) {
      return t('common.units.hoursMinutes', {
        hours: Math.floor(seconds / 3600),
        minutes: twoDigits(Math.floor((seconds % 3600) / 60)),
      })
    }
    return t('common.units.daysHours', {
      days: Math.floor(seconds / DAY),
      hours: Math.floor((seconds % DAY) / 3600),
    })
  }

  const ago = (iso: string, now: number) => {
    const seconds = secondsBetween(iso, now)
    if (seconds < 60) {
      return t('common.units.seconds', { seconds })
    }
    if (seconds < 3600) {
      return t('common.units.minutes', { minutes: Math.floor(seconds / 60) })
    }
    return seconds < DAY
      ? t('common.units.hours', { hours: Math.floor(seconds / 3600) })
      : t('common.units.days', { days: Math.floor(seconds / DAY) })
  }

  const memory = (bytes: number | undefined) => {
    if (bytes === undefined) {
      return ''
    }
    const megabytes = Math.round(bytes / 1_000_000)
    return megabytes < 1000
      ? t('common.units.megabytes', { value: integer.format(megabytes) })
      : t('common.units.gigabytes', { value: oneDecimal.format(bytes / 1_000_000_000) })
  }

  /** How long from `from` to `to`, or to `now` while it goes on. */
  const duration = ({ from, to }: { from: string | undefined; to: string | undefined }, now: number) =>
    from ? elapsed(secondsBetween(from, to ? new Date(to).getTime() : now)) : ''

  /** A duration in milliseconds, as `duration` words it. */
  const durationOfMs = (ms: number) => elapsed(Math.max(0, Math.round(ms / 1000)))

  return {
    clock: (iso: string | undefined) => (iso ? time.format(new Date(iso)) : ''),
    day: (iso: string | undefined) => (iso ? dateTime.format(new Date(iso)) : ''),
    dateAndTime: (iso: string) => ({ date: dateOnly.format(new Date(iso)), time: minute.format(new Date(iso)) }),
    percent: (rate: number) => t('common.units.percent', { value: integer.format(Math.round(rate * 100)) }),
    duration,
    durationOfMs,
    money: (value: number | undefined) => (value === undefined ? '' : dollars.format(value)),
    aiCredits: (value: number | undefined) =>
      value === undefined ? '' : t('common.units.aiCredits', { value: twoDecimals.format(value) }),
    tokens: (value: number | undefined) =>
      value === undefined ? '' : t('common.units.tokens', { value: compact.format(value) }),
    cpuTime: (ms: number | undefined) =>
      ms === undefined ? '' : t('common.units.cpuTime', { duration: durationOfMs(ms) }),
    memory,
    peakMemory: (bytes: number | undefined) =>
      bytes === undefined ? '' : t('common.units.peakMemory', { value: memory(bytes) }),
    activityLabel: (attempt: NonNullable<ActorSummary['attempt']>, now: number) => {
      const { waitingOn, lastActivityAt } = attempt
      if (waitingOn) {
        return t('common.activity.waiting', { tool: waitingOn.tool, ago: ago(waitingOn.at, now) })
      }
      return lastActivityAt === undefined ? undefined : t('common.activity.idle', { ago: ago(lastActivityAt, now) })
    },
  }
}

export type Format = ReturnType<typeof buildFormat>
