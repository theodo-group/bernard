import { useEffect, useState } from 'react'
import { utcDay } from '#viewer/shared/day.ts'
import { type Format, formatFor } from '#viewer/src/format-for.ts'
import { useCurrentLanguage } from '#viewer/src/i18n/current-language.ts'

export const NONE = '–'

export const orNone = (text: string) => text || NONE

export const utcDayOf = (iso: string | undefined) => (iso ? utcDay(iso) : '')

export const utcMinuteOf = (iso: string) => iso.slice(0, 'YYYY-MM-DDTHH:MM'.length).replace('T', ' ')

export function useFormat(): Format {
  return formatFor(useCurrentLanguage())
}

/** The current time, ticking every second while `ticking`: for what still runs. */
export function useNow(ticking: boolean): number {
  const [now, setNow] = useState(Date.now)
  useEffect(() => {
    if (!ticking) {
      return
    }
    const timer = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(timer)
  }, [ticking])
  return now
}
