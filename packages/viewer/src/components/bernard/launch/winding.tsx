import type { Tone } from '#viewer/src/components/tone.ts'

const TURNS = 1.4
const SAMPLES = 40

/** His shell's spiral around 0 0, from its heart to its rim: the way a shell grows. */
const COIL = `M${Array.from({ length: SAMPLES + 1 }, (_, index) => {
  const progress = index / SAMPLES
  const radius = 10.6 + 8.4 * progress
  const angle = (0.6 + TURNS * progress) * 2 * Math.PI
  return `${(radius * Math.cos(angle)).toFixed(2)} ${(radius * Math.sin(angle)).toFixed(2)}`
}).join('L')}`

const COLOR: Record<Tone, string> = {
  default: 'var(--muted)',
  accent: 'var(--launch-current)',
  success: 'var(--success)',
  warning: 'var(--warning)',
  danger: 'var(--danger)',
}

const WHOLE = [0.93]
/** A failed stretch is broken in three, so that it does not rest on its color alone. */
const BROKEN = [0.21, 0.15, 0.21, 0.15, 0.21]

export interface Stretch {
  name: string
  tone: Tone | undefined
}

/** One stretch of the spiral per step, in the color of its tone; the bare track is what remains. */
export function Winding({ steps }: { steps: Stretch[] }) {
  return (
    <g fill="none" strokeLinecap="butt" strokeWidth="5">
      <path d={COIL} stroke="var(--launch-track)" />
      {steps.map(
        ({ name, tone }, index) =>
          tone && (
            <path
              className={tone === 'accent' ? 'launch-current' : undefined}
              d={COIL}
              key={name}
              pathLength={steps.length}
              stroke={COLOR[tone]}
              strokeDasharray={[...(tone === 'danger' ? BROKEN : WHOLE), steps.length].join(' ')}
              strokeDashoffset={-index}
            />
          ),
      )}
    </g>
  )
}
