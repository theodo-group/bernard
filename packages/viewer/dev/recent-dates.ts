const DATE = /\d{4}-\d{2}-\d{2}T[\d:.]+Z/g

const WEEK_MS = 7 * 24 * 60 * 60 * 1000

/** The dates of a recorded JSON moved by whole weeks, the latest one into the week before `now`. */
export function recentDates(json: string, now: Date): string {
  const dates = (json.match(DATE) ?? []).map((date) => Date.parse(date))
  const shift = Math.floor((now.getTime() - Math.max(...dates)) / WEEK_MS) * WEEK_MS
  return json.replace(DATE, (date) => new Date(Date.parse(date) + shift).toISOString())
}
