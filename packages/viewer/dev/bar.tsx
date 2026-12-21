import { useState } from 'react'
import { ENDING_COOKIE, endingOf, LAUNCH_ENDINGS } from './launch-endings.ts'
import { MascotSheet } from './mascot-sheet.tsx'
import { pick, SUBJECTS, usePicked } from './variations.tsx'

const CHOICE =
  'cursor-pointer rounded-full px-2.5 py-1 focus-visible:outline-2 focus-visible:outline-accent aria-pressed:bg-foreground aria-pressed:text-background'

function Subject({ subject, names }: (typeof SUBJECTS)[number]) {
  const picked = usePicked(subject)
  return (
    <fieldset className="flex items-center gap-1">
      <legend className="float-left pe-1 text-muted">{subject}</legend>
      {names.map((name) => (
        <button
          aria-pressed={name === picked}
          className={CHOICE}
          key={name}
          onClick={() => pick({ subject, name })}
          type="button"
        >
          {name}
        </button>
      ))}
    </fieldset>
  )
}

function Ending() {
  const [ending, setEnding] = useState(() => endingOf(document.cookie))
  return (
    <label className="flex items-center gap-2">
      <span className="text-muted">Lancer simulé</span>
      <select
        className="rounded-full bg-default px-2.5 py-1"
        onChange={({ currentTarget: { value } }) => {
          // biome-ignore lint/suspicious/noDocumentCookie: the Cookie Store API is missing from Firefox, and this bar runs in development only
          document.cookie = `${ENDING_COOKIE}=${value}; path=/; max-age=31536000; samesite=strict`
          setEnding(endingOf(document.cookie))
        }}
        value={ending}
      >
        {LAUNCH_ENDINGS.map(({ id, label }) => (
          <option key={id} value={id}>
            {label}
          </option>
        ))}
      </select>
    </label>
  )
}

export function DevBar() {
  const [sheet, setSheet] = useState(false)
  return (
    <>
      {sheet && <MascotSheet />}
      <aside
        aria-label="Variations"
        className="sticky bottom-3 z-30 mx-auto mb-3 flex max-w-[calc(100%-1.5rem)] flex-wrap items-center gap-x-5 gap-y-1 rounded-3xl border border-separator bg-surface px-4 py-1.5 text-xs shadow-lg"
      >
        {SUBJECTS.map((one) => (
          <Subject key={one.subject} {...one} />
        ))}
        <Ending />
        <button aria-pressed={sheet} className={CHOICE} onClick={() => setSheet(!sheet)} type="button">
          planche
        </button>
      </aside>
    </>
  )
}
