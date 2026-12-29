/** A duration in milliseconds, as a person reads it: `15 min`, `90 s`, `1 h`. */
export const spoken = (ms: number) =>
  ms % 3_600_000 === 0 ? `${ms / 3_600_000} h` : ms % 60_000 === 0 ? `${ms / 60_000} min` : `${ms / 1000} s`

export function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

const twoDigits = (value: number) => String(value).padStart(2, '0')

export const formatMinute = (date: Date) =>
  `${date.getFullYear()}-${twoDigits(date.getMonth() + 1)}-${twoDigits(date.getDate())} ${twoDigits(date.getHours())}:${twoDigits(date.getMinutes())}`

export const formatSecond = (date: Date) => `${formatMinute(date)}:${twoDigits(date.getSeconds())}`
