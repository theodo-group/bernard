import { LOOKS, type Mood } from './looks.tsx'
import { CORAL, INK, PAGE_INK } from './marks.tsx'

export type Peeking = Extract<Mood, 'fired-up' | 'impatient' | 'crying' | 'asleep'>

const STALKS = 'M192 300 L166 222 M228 298 L256 216'
const STROKE = { stroke: INK, strokeLinecap: 'round', strokeLinejoin: 'round' } as const

const SNORES = (
  <path d="M44 176 H84 L44 220 H84 M-22 84 H36 L-22 146 H36" fill="none" stroke={PAGE_INK} strokeWidth="16" />
)

/** His eyes above an edge he hides behind, for 14 to 30 px high: at that size, his eyes are all that reads. */
export function Peek({ mood, className }: { mood: Peeking; className: string }) {
  return (
    <span aria-hidden className={`bernard-peek ${className}`} data-mood={mood}>
      <svg aria-hidden="true" viewBox="104 118 216 132" {...STROKE} strokeWidth="11">
        {mood === 'asleep' && SNORES}
        <path d={STALKS} strokeWidth="30" />
        <path d={STALKS} stroke={CORAL} strokeWidth="14" />
        {LOOKS[mood].face}
      </svg>
    </span>
  )
}

/** His two eyes alone, in the place of a dot or a spinner: they glance aside now and then, or read along while it loads. */
export function Watch({ reading = false, className }: { reading?: boolean; className: string }) {
  return (
    <svg
      aria-hidden="true"
      className={`bernard-watch ${className}`}
      data-reading={reading || undefined}
      viewBox="0 0 32 16"
      {...STROKE}
      strokeWidth="2"
    >
      <circle cx="8" cy="8" fill="#FFFFFF" r="6.8" />
      <circle cx="24" cy="8" fill="#FFFFFF" r="6.8" />
      <g className="bernard-pupils" fill={INK} stroke="none">
        <circle cx="6" cy="8" r="3.4" />
        <circle cx="22" cy="8" r="3.4" />
      </g>
    </svg>
  )
}
