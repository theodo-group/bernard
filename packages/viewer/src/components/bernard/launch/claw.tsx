const JAWS = [
  { jaw: 'launch-palm', d: 'M12 14L6.4 5.7A10 10 0 1 0 21.7 16.4Z' },
  { jaw: 'launch-thumb', d: 'M12 14L17.3 5.5A10 10 0 0 1 18.4 21.7Z' },
]

/** What he holds: a step, finished. */
const Token = () => (
  <g className="launch-token">
    <circle cx="12" cy="5.6" fill="var(--success)" r="5.4" stroke="var(--launch-ink)" strokeWidth="1.8" />
    <path
      d="M9.6 5.8 L11.3 7.4 L14.4 4"
      fill="none"
      stroke="var(--success-foreground)"
      strokeLinecap="round"
      strokeLinejoin="round"
      strokeWidth="1.8"
    />
  </g>
)

interface ClawProps {
  /** What his jaws do as they show: wait open, close on a step and keep it, or catch it and store it in the shell. */
  act: 'wait' | 'keep' | 'store'
}

/** His claw on a 24 by 24 square. Both jaws take their outline before their color, so that shut they make one piece. */
export const Claw = ({ act }: ClawProps) => (
  <g className="launch-claw" data-act={act}>
    <g stroke="var(--launch-ink)" strokeLinejoin="round" strokeWidth="3.6">
      {JAWS.map(({ jaw, d }) => (
        <path className={jaw} d={d} key={jaw} />
      ))}
    </g>
    <g fill="var(--bernard-coral)">
      {JAWS.map(({ jaw, d }) => (
        <path className={jaw} d={d} key={jaw} />
      ))}
    </g>
    {act !== 'wait' && <Token />}
  </g>
)
