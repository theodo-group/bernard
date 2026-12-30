import type { ReactNode } from 'react'
import type { Tone } from '#viewer/src/components/tone.ts'

interface Mark {
  color: string
  shape: ReactNode
}

const LINE = { fill: 'none', stroke: 'currentColor', strokeLinecap: 'round', strokeWidth: 2 } as const

/** One silhouette for each state, so that none rests on its color. */
const MARKS: Record<Tone | 'todo' | 'queued', Mark> = {
  success: {
    color: 'text-success',
    shape: (
      <>
        <circle cx="7" cy="7" fill="currentColor" r="7" />
        <path
          d="M4 7.4 L6.2 9.6 L10 5"
          {...LINE}
          stroke="var(--success-foreground)"
          strokeLinejoin="round"
          strokeWidth="1.8"
        />
      </>
    ),
  },
  accent: {
    color: 'text-accent-soft-foreground',
    shape: (
      <>
        <circle cx="7" cy="7" r="6" {...LINE} />
        <circle cx="7" cy="7" fill="currentColor" r="2.8" />
      </>
    ),
  },
  warning: {
    color: 'text-warning-soft-foreground',
    shape: (
      <>
        <path d="M7 0 L14 7 L7 14 L0 7 Z" fill="currentColor" />
        <path d="M7 4 V7.4 M7 10 V10.1" {...LINE} stroke="var(--surface)" strokeWidth="1.8" />
      </>
    ),
  },
  danger: {
    color: 'text-danger',
    shape: <path d="M2.2 2.2 L11.8 11.8 M11.8 2.2 L2.2 11.8" {...LINE} strokeWidth="3" />,
  },
  default: {
    color: 'text-muted',
    shape: <rect fill="currentColor" height="10" rx="1.5" width="10" x="2" y="2" />,
  },
  queued: {
    color: 'text-muted',
    shape: <circle cx="7" cy="7" r="5.5" {...LINE} strokeDasharray="2.4 2.4" strokeWidth="2" />,
  },
  todo: { color: 'text-muted', shape: <circle cx="7" cy="7" r="4" {...LINE} strokeWidth="1.5" /> },
}

export function StepMark({ mark }: { mark: Tone | 'queued' | undefined }) {
  const { color, shape } = MARKS[mark ?? 'todo']
  return (
    <svg aria-hidden="true" className={`size-3.5 ${color}`} viewBox="0 0 14 14">
      {shape}
    </svg>
  )
}
