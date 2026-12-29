import type { StepProfile } from '#viewer/shared/project.ts'
import { useFormat } from '#viewer/src/format.ts'

const OUTCOMES = [
  { rate: 'firstPassRate', label: 'passed first time', mark: '✓', bar: 'bg-success' },
  { rate: 'passedAfterRetryRate', label: 'passed after a retry', mark: '↻', bar: 'bg-warning-soft-foreground' },
  { rate: 'notPassedRate', label: 'not passed', mark: '✗', bar: 'bg-danger bar-hatched' },
] as const

// Keep each part's mark and figure in the text colour: colour alone fails WCAG 1.4.1. The three fills share a lightness, so a
// red-green colour-blind reader tells the not-passed part by its hatching, and the retry part takes the bronze, as the gold
// fails the 3:1 of WCAG 1.4.11 on a white card.
export function OutcomeBar({ profile }: { profile: StepProfile }) {
  const { percent } = useFormat()
  const summary = OUTCOMES.map(({ rate, label }) => `${percent(profile[rate])} ${label}`).join(', ')
  return (
    <div aria-label={summary} className="flex min-w-36 flex-col gap-1" role="img" title={summary}>
      <div className="flex h-2.5 gap-0.5 overflow-hidden rounded-full">
        {OUTCOMES.filter(({ rate }) => profile[rate] > 0).map(({ rate, bar }) => (
          <span className={`h-full min-w-2 ${bar}`} key={rate} style={{ flex: `${profile[rate]} 1 0` }} />
        ))}
      </div>
      <div className="flex justify-between gap-2 text-xs tabular-nums">
        {OUTCOMES.map(({ rate, mark }) => (
          <span className={profile[rate] > 0 ? 'text-foreground' : 'text-muted'} key={rate}>
            {mark} {percent(profile[rate])}
          </span>
        ))}
      </div>
    </div>
  )
}

export function OutcomeLegend() {
  return (
    <ul aria-label="Outcome legend" className="flex flex-wrap gap-x-4 gap-y-1 text-muted text-xs">
      {OUTCOMES.map(({ rate, label, mark, bar }) => (
        <li className="flex items-center gap-1.5" key={rate}>
          <span aria-hidden className={`h-2.5 w-4 rounded-sm ${bar}`} />
          <span className="text-foreground">{mark}</span> {label}
        </li>
      ))}
    </ul>
  )
}
