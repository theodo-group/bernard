import type { ReactNode } from 'react'
import { Gear } from './gear.tsx'

/** Whether his eyes stand out of the shell, smile over it, or stay inside. */
export type Eyes = 'out' | 'glad' | 'inside'

const EYES = [
  { x: 20.5, y: 9, root: 26 },
  { x: 31.5, y: 5.5, root: 31 },
]

const Smoke = () => (
  <g className="launch-smoke" fill="var(--launch-puff)">
    <circle cx="51" cy="3.5" r="2" />
    <circle cx="55.5" cy="-.5" r="2.7" />
    <circle cx="61.5" cy="-3.5" r="3.4" />
  </g>
)

const EyePair = ({ eyes }: { eyes: Eyes }) => (
  <g className="launch-eyes" data-eyes={eyes} stroke="var(--launch-ink)" strokeWidth="2">
    {EYES.map(({ x, y, root }) => (
      <g key={x}>
        <path d={`M${x} ${y} L${root} 34`} fill="none" strokeWidth="6" />
        <path d={`M${x} ${y} L${root} 34`} fill="none" stroke="var(--bernard-coral)" strokeWidth="2.6" />
        {eyes === 'glad' ? (
          <>
            <circle cx={x} cy={y} fill="var(--bernard-coral)" r="5.4" />
            <path d={`M${x - 3} ${y + 1.6} Q${x} ${y - 4.8} ${x + 3} ${y + 1.6}`} fill="none" />
          </>
        ) : (
          <g className="launch-eye">
            <circle cx={x} cy={y} fill="#FFFFFF" r="5.4" />
            <circle cx={x - 1.3} cy={y + 0.9} fill="#1F2A44" r="2.5" stroke="none" />
          </g>
        )}
      </g>
    ))}
  </g>
)

/** His shell on a 64 by 64 square, his eyes coming out from behind its rim and the `children` wound on it. */
export const Shell = ({ eyes, running, children }: { eyes: Eyes; running: boolean; children: ReactNode }) => (
  <g strokeLinecap="round" strokeLinejoin="round">
    {running && <Smoke />}
    <g stroke="var(--launch-ink)" strokeWidth="2">
      <path d="M44 10 H51 V28 H44 Z" fill="var(--launch-chimney)" />
      <rect fill="var(--launch-gold)" height="4.6" rx="1.4" width="11" x="42" y="7" />
    </g>
    <EyePair eyes={eyes} />
    <circle cx="34" cy="38" fill="var(--launch-bare)" r="22" />
    <g transform="translate(34 38)">{children}</g>
    <circle cx="34" cy="38" fill="none" r="22" stroke="var(--launch-ink)" strokeWidth="2.4" />
    <g transform="translate(34 38)">
      <Gear />
    </g>
  </g>
)
