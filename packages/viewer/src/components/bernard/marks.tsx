import type { ReactNode } from 'react'

export const INK = '#1F2A44'
export const CORAL = '#FF7A45'
export const GOLD = '#FFC845'
export const TEAR = '#6EC6FF'
export const RED = '#E5304F'
export const STEEL = '#B8C4D6'

/** Marks drawn outside his body take the page's ink, so that they show on a dark page. */
export const PAGE_INK = 'var(--foreground, #1F2A44)'

const EYES = { left: { x: 160, y: 192 }, right: { x: 262, y: 184 } }
export const STAR = 'M0 -31 L9 -11 L30 -9 L14 6 L19 27 L0 16 L-19 27 L-14 6 L-30 -9 L-9 -11 Z'
const SPARKLE = 'M0 -26 Q4 -4 26 0 Q4 4 0 26 Q-4 4 -26 0 Q-4 -4 0 -26 Z'
export const SPIRAL = 'M0 0 C6 -8 14 2 6 9 C-4 17 -18 6 -13 -8 C-7 -24 18 -22 23 -3 C27 18 6 31 -12 26'
const DROP = 'M0 -24 C10 -6 16 2 16 11 A16 16 0 1 1 -16 11 C-16 2 -10 -6 0 -24 Z'

export const Eyes = ({ children }: { children: (side: 1 | -1) => ReactNode }) => (
  <>
    <g transform={`translate(${EYES.left.x} ${EYES.left.y}) scale(1.3)`}>
      <g className="bernard-gaze">{children(1)}</g>
    </g>
    <g transform={`translate(${EYES.right.x} ${EYES.right.y}) scale(1.3)`}>
      <g className="bernard-gaze">{children(-1)}</g>
    </g>
  </>
)

export const Ball = ({ r = 36 }: { r?: number }) => <circle fill="#FFFFFF" r={r} />
export const Lid = () => <circle fill={CORAL} r="33" />

export const Sweat = ({ at, scale = 1 }: { at: string; scale?: number }) => (
  <path className="bernard-beat" d={DROP} fill={TEAR} transform={`translate(${at}) scale(${scale})`} />
)

export const Sparkle = ({ at, scale = 1 }: { at: string; scale?: number }) => (
  <path
    className="bernard-beat"
    d={SPARKLE}
    fill={GOLD}
    strokeWidth="6"
    transform={`translate(${at}) scale(${scale})`}
  />
)

export const Blush = ({ strong = false }: { strong?: boolean }) => (
  <g fill="#FF5C6E" opacity={strong ? 0.9 : 0.6} stroke="none">
    <ellipse cx="163" cy="340" rx="15" ry="9" />
    <ellipse cx="257" cy="338" rx="15" ry="9" />
  </g>
)

/** The vertical lines that fall on a manga face when all is lost. */
export const Gloom = () => (
  <g opacity=".75" stroke="#3E5C9A" strokeWidth="8">
    {[228, 256, 284, 312, 340, 368, 396].map((x, index) => (
      <path d={`M${x} ${index % 2 ? 128 : 140} V${index % 2 ? 214 : 190}`} key={x} />
    ))}
  </g>
)

export const OpenSmile = () => (
  <g>
    <path d="M176 330 Q210 322 244 330 Q242 374 210 374 Q178 374 176 330 Z" fill="#7A1730" />
    <path d="M190 362 Q210 344 230 362 Q222 372 210 372 Q198 372 190 362 Z" fill="#FF8FA0" stroke="none" />
  </g>
)

/** His mouth and cheeks, larger than at rest: a manga face is mostly its expression. */
export const Face = ({ children }: { children: ReactNode }) => (
  <g transform="translate(210 346) scale(1.28) translate(-210 -346)">{children}</g>
)
