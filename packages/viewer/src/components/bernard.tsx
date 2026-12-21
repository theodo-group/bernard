import { useId } from 'react'
import { LOOKS, type Mood } from './bernard/looks.tsx'
import { CORAL } from './bernard/marks.tsx'

const TEETH = [0, 45, 90, 135, 180, 225, 270, 315]

/** The walking legs, each turning at its hip; `a` and `b` step in turn. */
const LEGS = [
  { d: 'M168 366 L128 388 L120 430', hip: '168px 366px', pair: 'a' },
  { d: 'M194 378 L168 406 L164 440', hip: '194px 378px', pair: 'b' },
  { d: 'M228 378 L250 408 L252 440', hip: '228px 378px', pair: 'a' },
  { d: 'M252 366 L292 390 L300 430', hip: '252px 366px', pair: 'b' },
]

const EYES = [
  { x: 174, y: 208, pupil: { x: 168, y: 212 }, glint: { x: 164, y: 207 } },
  { x: 248, y: 202, pupil: { x: 242, y: 206 }, glint: { x: 238, y: 201 } },
]

function Claws({ raised }: { raised: 'down' | 'big-up' | 'both-up' }) {
  const small = raised === 'both-up' ? 'M256 346 L316 306' : 'M248 356 L282 360'
  const big = raised === 'down' ? 'M160 350 L118 352' : 'M160 350 L96 300'
  return (
    <>
      {/* small claw */}
      <path d={small} fill="none" strokeWidth="22" />
      <path d={small} fill="none" stroke={CORAL} strokeWidth="9" />
      <g transform={raised === 'both-up' ? 'translate(34 -62)' : undefined}>
        <path
          className="bernard-claw"
          d="M296 356 L316 344 A27 27 0 1 1 296 330 Z"
          fill={CORAL}
          style={{ transformOrigin: '290px 352px' }}
        />
      </g>

      {/* big claw */}
      <path d={big} fill="none" strokeWidth="22" />
      <path d={big} fill="none" stroke={CORAL} strokeWidth="9" />
      <path
        d="M100 336 L118 292 A44 44 0 1 1 72 304 Z"
        fill={CORAL}
        transform={raised === 'down' ? undefined : 'translate(-26 -66)'}
      />
    </>
  )
}

/**
 * Bernard the taktician, the hermit crab, from the factory's `docs/assets/bernard.svg`. Idle, he holds
 * still; with a `mood`, his face and what surrounds him say it, the manga way; while `working`, he blinks, walks, his gear turns, his chimney smokes and his small claw snaps. The motion is in bernard/bernard.css. Decorative: the page says in words what he shows.
 */
export function Bernard({
  working = false,
  mood = 'neutral',
  className = '',
}: {
  working?: boolean
  mood?: Mood
  className?: string
}) {
  const id = useId()
  const look = mood === 'neutral' ? undefined : LOOKS[mood]
  return (
    <svg
      aria-hidden="true"
      className={`bernard ${className}`}
      data-mood={mood}
      data-working={working || undefined}
      viewBox="0 0 512 512"
    >
      <defs>
        <clipPath id={`${id}shell`}>
          <circle cx="320" cy="238" r="122" />
        </clipPath>
        <g id={`${id}gear`}>
          {TEETH.map((angle) => (
            <rect height="16" key={angle} rx="3" transform={`rotate(${angle})`} width="14" x="-7" y="-36" />
          ))}
          <circle r="26" />
        </g>
      </defs>

      <ellipse className="bernard-shadow" cx="270" cy="440" fill="#1F2A44" opacity=".12" rx="200" ry="14" />

      <g className="bernard-body" stroke="#1F2A44" strokeLinecap="round" strokeLinejoin="round" strokeWidth="7">
        {look?.chimney === undefined ? (
          <g className="bernard-smoke" fill="#E8EEF5">
            <circle cx="394" cy="58" r="12" />
            <circle cx="423" cy="38" r="16" />
            <circle cx="462" cy="24" r="19" />
          </g>
        ) : (
          look.chimney
        )}

        {/* chimney */}
        <rect fill="#4A5878" height="72" width="38" x="349" y="84" />
        <rect fill="#FFC845" height="20" rx="5" width="54" x="341" y="70" />

        {/* walking legs, behind the body */}
        <g fill="none">
          {LEGS.map(({ d, hip, pair }) => (
            <g className={`bernard-leg-${pair}`} key={d} style={{ transformOrigin: hip }}>
              <path d={d} strokeWidth="22" />
              <path d={d} stroke="#FF7A45" strokeWidth="9" />
            </g>
          ))}
        </g>

        {/* shell */}
        <circle cx="320" cy="238" fill="#1E8580" r="122" />
        <g clipPath={`url(#${id}shell)`} stroke="none">
          <circle cx="306" cy="222" fill="#2FA8A1" r="118" />
        </g>
        <circle cx="320" cy="238" fill="none" r="122" />
        <path d="M244 160 A110 110 0 0 1 300 128" fill="none" stroke="#FFFFFF" strokeOpacity=".55" strokeWidth="8" />

        {/* spiral winding into the gear */}
        <path d="M430 232 A92 92 0 0 0 246 232 A70 70 0 0 0 386 232 A48 48 0 0 0 290 232" fill="none" />
        <g transform="translate(338 244)">
          <g className="bernard-gear">
            <use fill="#1F2A44" href={`#${id}gear`} strokeWidth="12" />
            <use fill="#FFC845" href={`#${id}gear`} stroke="none" />
          </g>
          <circle fill="#1E8580" r="9" strokeWidth="6" />
        </g>

        {/* shell opening */}
        <ellipse cx="214" cy="322" fill="#FFD9C2" rx="82" ry="62" />
        <ellipse cx="216" cy="326" fill="#16314A" rx="66" ry="48" stroke="none" />

        {/* eye stalks */}
        <g fill="none">
          <path d="M192 300 L176 222" strokeWidth="22" />
          <path d="M228 298 L246 216" strokeWidth="22" />
          <path d="M192 300 L176 222" stroke="#FF7A45" strokeWidth="9" />
          <path d="M228 298 L246 216" stroke="#FF7A45" strokeWidth="9" />
        </g>

        {/* body */}
        {look === undefined ? (
          <>
            <ellipse cx="210" cy="338" fill={CORAL} rx="62" ry="44" />
            <ellipse cx="166" cy="344" fill="#FF9F8A" rx="11" ry="7" stroke="none" />
            <ellipse cx="252" cy="342" fill="#FF9F8A" rx="11" ry="7" stroke="none" />
            <path d="M196 344 Q210 358 224 344" fill="none" strokeWidth="6" />
          </>
        ) : (
          <ellipse cx="210" cy="342" fill={CORAL} rx="78" ry="56" />
        )}

        <Claws raised={look?.claws ?? 'down'} />

        {/* eyes */}
        {look?.face ??
          EYES.map(({ x, y, pupil, glint }) => (
            <g className="bernard-eye" key={x}>
              <circle cx={x} cy={y} fill="#FFFFFF" r="25" />
              <circle cx={pupil.x} cy={pupil.y} fill="#1F2A44" r="11" stroke="none" />
              <circle cx={glint.x} cy={glint.y} fill="#FFFFFF" r="4" stroke="none" />
            </g>
          ))}
        {look?.marks && <g className="bernard-marks">{look.marks}</g>}
      </g>
    </svg>
  )
}
