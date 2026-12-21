import type { ReactNode } from 'react'
import {
  Ball,
  Blush,
  CORAL,
  Eyes,
  Face,
  Gloom,
  GOLD,
  INK,
  Lid,
  OpenSmile,
  PAGE_INK,
  RED,
  SPIRAL,
  Sparkle,
  STAR,
  STEEL,
  Sweat,
  TEAR,
} from './marks.tsx'

export type Mood = 'neutral' | 'asleep' | 'fired-up' | 'happy' | 'starry' | 'impatient' | 'dizzy' | 'shocked' | 'crying'

interface Look {
  /** Over his body: eyes, brows and mouth. */
  face: ReactNode
  /** Around him: drops, stars, letters. */
  marks?: ReactNode
  /** What leaves his chimney instead of the smoke. */
  chimney?: ReactNode
  claws?: 'down' | 'big-up' | 'both-up'
}

export const LOOKS: Record<Exclude<Mood, 'neutral'>, Look> = {
  asleep: {
    face: (
      <>
        <Eyes>
          {() => (
            <>
              <Lid />
              <path d="M-20 2 Q0 20 20 2" fill="none" strokeWidth="9" />
            </>
          )}
        </Eyes>
        <Face>
          <Blush />
          <path d="M198 348 Q210 340 222 348" fill="none" strokeWidth="7" />
        </Face>
        <g className="bernard-bubble" style={{ transformOrigin: '226px 350px' }}>
          <circle cx="254" cy="366" fill="#BFE6FF" opacity=".9" r="30" strokeWidth="5" />
          <path d="M240 356 Q246 346 256 346" fill="none" stroke="#FFFFFF" strokeWidth="6" />
        </g>
      </>
    ),
    marks: (
      <g fill="none" stroke={PAGE_INK} strokeWidth="11">
        <path className="bernard-beat" d="M76 190 H106 L76 224 H106" />
        <path className="bernard-beat" d="M30 112 H72 L30 158 H72" />
        <path className="bernard-beat" d="M-18 18 H38 L-18 78 H38" />
      </g>
    ),
    chimney: null,
  },
  'fired-up': {
    face: (
      <>
        <Eyes>
          {() => (
            <>
              <Ball />
              <circle cx="-7" cy="9" fill={INK} r="17" stroke="none" />
              <circle cx="-13" cy="3" fill="#FFFFFF" r="6" stroke="none" />
            </>
          )}
        </Eyes>
        <path d="M120 146 C122 104 160 88 206 86 C254 84 292 98 300 136 Z" fill={GOLD} />
        <path d="M182 128 L187 82 Q206 73 227 80 L236 124 Z" fill={GOLD} />
        <path d="M104 154 Q208 118 316 142" fill="none" strokeWidth="32" />
        <path d="M104 154 Q208 118 316 142" fill="none" stroke={GOLD} strokeWidth="18" />
        <Face>
          <Blush />
          <path d="M186 346 Q210 368 234 346" fill="none" strokeWidth="7" />
        </Face>
      </>
    ),
    marks: (
      <g transform="translate(68 262) rotate(-12)">
        <path
          d="M-11 18 V-82 C-34 -92 -38 -122 -18 -138 V-110 L0 -100 L18 -110 V-138 C38 -122 34 -92 11 -82 V18 Q0 30 -11 18 Z"
          fill={STEEL}
        />
      </g>
    ),
    chimney: (
      <g className="bernard-smoke" fill="#E8EEF5">
        <circle cx="376" cy="42" r="17" />
        <circle cx="404" cy="6" r="25" />
        <circle cx="452" cy="-26" r="34" />
      </g>
    ),
    claws: 'big-up',
  },
  happy: {
    face: (
      <>
        <Eyes>
          {() => (
            <>
              <Lid />
              <path d="M-20 10 Q0 -22 20 10" fill="none" strokeWidth="10" />
            </>
          )}
        </Eyes>
        <Face>
          <Blush strong />
          <OpenSmile />
        </Face>
      </>
    ),
    marks: (
      <g className="bernard-note" stroke={PAGE_INK}>
        <path d="M70 196 V130 L108 118 V182" fill="none" strokeWidth="9" />
        <ellipse cx="58" cy="198" fill={PAGE_INK} rx="13" ry="10" strokeWidth="4" />
        <ellipse cx="96" cy="184" fill={PAGE_INK} rx="13" ry="10" strokeWidth="4" />
      </g>
    ),
  },
  starry: {
    face: (
      <>
        <Eyes>
          {() => (
            <>
              <Ball r={41} />
              <path d={STAR} fill={GOLD} strokeWidth="5" />
              <circle cx="-8" cy="-8" fill="#FFFFFF" r="5" stroke="none" />
            </>
          )}
        </Eyes>
        <Face>
          <Blush strong />
          <OpenSmile />
        </Face>
      </>
    ),
    marks: (
      <>
        <Sparkle at="34 130" scale={1.6} />
        <Sparkle at="92 62" />
        <Sparkle at="470 180" scale={1.1} />
        <Sparkle at="450 340" scale={0.7} />
        <Sparkle at="212 86" scale={0.9} />
      </>
    ),
    claws: 'both-up',
  },
  impatient: {
    face: (
      <>
        <Eyes>
          {() => (
            <>
              <Ball />
              <circle cx="-12" cy="10" fill={INK} r="12" stroke="none" />
              <path d="M-36 2 A36 36 0 0 1 36 2 Z" fill={CORAL} />
            </>
          )}
        </Eyes>
        <Face>
          <Blush strong />
          <path d="M186 360 Q210 332 234 360" fill="none" strokeWidth="9" />
        </Face>
      </>
    ),
    marks: (
      <>
        <g className="bernard-vein" fill="none" stroke={RED} strokeWidth="13">
          <path d="M372 150 Q374 174 350 176 M392 150 Q390 174 414 176 M372 214 Q374 192 350 190 M392 214 Q390 192 414 190" />
        </g>
        <g fill={PAGE_INK} stroke="none">
          <circle className="bernard-beat" cx="36" cy="140" r="9" />
          <circle className="bernard-beat" cx="64" cy="140" r="9" />
          <circle className="bernard-beat" cx="92" cy="140" r="9" />
        </g>
      </>
    ),
    claws: 'big-up',
  },
  dizzy: {
    face: (
      <>
        <Eyes>
          {(side) => (
            <>
              <Ball r={40} />
              <path d={SPIRAL} fill="none" strokeWidth="7" transform={`scale(${side * 1.1} 1.1)`} />
            </>
          )}
        </Eyes>
        <Face>
          <path d="M174 350 Q186 336 198 350 T222 350 T246 350" fill="none" strokeWidth="8" />
          <path d="M208 354 Q208 378 220 378 Q232 378 230 352" fill="#FF8FA0" strokeWidth="6" />
        </Face>
        <Sweat at="92 232" />
      </>
    ),
    marks: (
      <>
        <g fill="none" stroke={PAGE_INK} strokeWidth="13">
          <path d="M30 98 Q32 62 62 64 Q94 68 88 98 Q84 116 62 126 V142" />
          <path d="M62 168 V169" strokeWidth="17" />
        </g>
        <g className="bernard-orbit">
          <path d={STAR} fill={GOLD} transform="translate(138 92) scale(.8) rotate(-12)" />
          <path d={STAR} fill={GOLD} transform="translate(212 66)" />
          <path d={STAR} fill={GOLD} transform="translate(286 86) scale(.8) rotate(14)" />
        </g>
      </>
    ),
  },
  shocked: {
    face: (
      <>
        <Gloom />
        <Eyes>
          {() => (
            <>
              <Ball r={46} />
              <circle fill={INK} r="6" stroke="none" />
            </>
          )}
        </Eyes>
        <Face>
          <ellipse cx="210" cy="356" fill="#7A1730" rx="27" ry="36" />
          <path d="M190 378 Q210 360 230 378 Q222 391 210 391 Q198 391 190 378 Z" fill="#FF8FA0" stroke="none" />
        </Face>
      </>
    ),
    marks: (
      <>
        <path
          className="bernard-beat"
          d="M96 60 L66 116 L92 116 L58 184 L128 100 L102 100 L132 60 Z"
          fill={GOLD}
          stroke={INK}
        />
        <Sweat at="84 232" scale={1.2} />
        <Sweat at="330 112" />
      </>
    ),
    claws: 'both-up',
  },
  crying: {
    face: (
      <>
        <Gloom />
        <g className="bernard-tears" fill={TEAR} strokeWidth="6">
          <path d="M134 206 C130 270 122 330 108 438 H156 C160 340 174 270 184 206 Z" />
          <path d="M238 198 C246 270 256 330 262 438 H312 C306 340 296 270 288 198 Z" />
          <path
            className="bernard-stream"
            d="M154 240 Q148 320 136 420 M266 236 Q274 320 284 420"
            fill="none"
            stroke="#FFFFFF"
            strokeWidth="7"
          />
        </g>
        <Eyes>
          {(side) => (
            <g transform={`scale(${side} 1)`}>
              <Lid />
              <path d="M-21 8 Q0 -14 21 8" fill="none" strokeWidth="10" />
              <path d="M-34 -32 L16 -54" stroke={PAGE_INK} strokeWidth="11" />
            </g>
          )}
        </Eyes>
        <Face>
          <path
            d="M184 368 Q180 334 210 334 Q240 334 236 368 Q228 356 220 366 Q210 356 200 366 Q192 356 184 368 Z"
            fill="#7A1730"
          />
        </Face>
      </>
    ),
    marks: (
      <path
        className="bernard-puddle"
        d="M58 442 Q68 422 120 428 Q210 418 310 428 Q368 422 378 442 Q366 464 214 464 Q70 464 58 442 Z"
        fill={TEAR}
        strokeWidth="6"
      />
    ),
    chimney: null,
  },
}
