const TEETH = 8

const round = (value: number) => Math.round(value * 100) / 100

function point({ radius, turn }: { radius: number; turn: number }) {
  const angle = turn * 2 * Math.PI
  return `${round(radius * Math.cos(angle))} ${round(radius * Math.sin(angle))}`
}

const GEAR = `M${Array.from({ length: TEETH }, (_, tooth) =>
  [
    { radius: 5.4, turn: (tooth - 0.29) / TEETH },
    { radius: 7.8, turn: (tooth - 0.17) / TEETH },
    { radius: 7.8, turn: (tooth + 0.17) / TEETH },
    { radius: 5.4, turn: (tooth + 0.29) / TEETH },
  ].map(point),
)
  .flat()
  .join('L')}Z`

/** The gear at the heart of his shell, centered on 0 0. */
export const Gear = () => (
  <g stroke="var(--launch-ink)" strokeLinejoin="round" strokeWidth="1.5">
    <path className="launch-gear" d={GEAR} fill="var(--launch-gold)" />
    <circle fill="var(--launch-bare)" r="2.2" />
  </g>
)
