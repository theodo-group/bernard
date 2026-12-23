import { FEATURE_STATES, type ProjectFilters, TREND_PERIODS, type TrendPeriod } from '#viewer/shared/project.ts'
import { BadRequest } from './route.ts'

const DATE = /^\d{4}-\d{2}-\d{2}$/

export function filtersOf({ searchParams }: URL): ProjectFilters {
  const states = searchParams.getAll('state').map((state) => {
    const known = FEATURE_STATES.find((candidate) => candidate === state)
    if (known === undefined) {
      throw new BadRequest(`no such state: ${state}`)
    }
    return known
  })
  const [from, to] = ['from', 'to'].map((name) => {
    const date = searchParams.get(name) ?? undefined
    if (date !== undefined && !DATE.test(date)) {
      throw new BadRequest(`${name} is a date, YYYY-MM-DD`)
    }
    return date
  })
  const features = searchParams.getAll('feature')
  const steps = searchParams.getAll('step')
  return {
    ...(states.length > 0 && { states }),
    ...(from !== undefined && { from }),
    ...(to !== undefined && { to }),
    ...(features.length > 0 && { features }),
    ...(steps.length > 0 && { steps }),
  }
}

export function readingOf({ searchParams }: URL): string {
  const reading = searchParams.get('reading')
  if (reading === null) {
    throw new BadRequest('reading names the page’s reading of the records')
  }
  return reading
}

export function periodOf({ searchParams }: URL): TrendPeriod {
  const by = searchParams.get('by') ?? 'month'
  const period = TREND_PERIODS.find((candidate) => candidate === by)
  if (period === undefined) {
    throw new BadRequest(`by is one of ${TREND_PERIODS.join(', ')}`)
  }
  return period
}
