import type { ReactNode } from 'react'
import { LaunchScene } from '#viewer/src/components/bernard/launch/scene.tsx'
import { Loading } from '#viewer/src/components/bernard/loading.tsx'
import type { Mood } from '#viewer/src/components/bernard/looks.tsx'
import { Peek } from '#viewer/src/components/bernard/peek.tsx'
import { Bernard } from '#viewer/src/components/bernard.tsx'
import { StepMark } from '#viewer/src/components/graph/step-mark.tsx'
import { ProgressDots } from '#viewer/src/components/home/progress-dots.tsx'
import { LiveDot } from '#viewer/src/components/status.tsx'
import type { Tone } from '#viewer/src/components/tone.ts'

const MOODS: Mood[] = ['neutral', 'asleep', 'fired-up', 'happy', 'starry', 'impatient', 'dizzy', 'shocked', 'crying']

const PROGRESS: { title: string; tones: (Tone | undefined)[]; current?: number }[] = [
  { title: 'pas commencé', tones: [undefined, undefined, undefined, undefined] },
  { title: 'en cours', tones: ['success', 'success', 'accent', undefined], current: 2 },
  { title: 'bloqué', tones: ['success', 'warning', undefined, undefined] },
  { title: 'échoué', tones: ['success', 'success', 'danger', undefined] },
  { title: 'arrêté', tones: ['success', 'default', undefined, undefined] },
  { title: 'livré', tones: ['success', 'success', 'success', 'success'] },
]

const stepsOf = (tones: (Tone | undefined)[], current?: number) =>
  tones.map((tone, index) => ({ name: `étape ${index + 1}`, tone, current: index === current }))

function Sample({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="flex flex-col items-start justify-end gap-2">
      {children}
      <span className="text-muted text-xs">{title}</span>
    </div>
  )
}

/** Every state of the mascot side by side: most need a live run to show on a page. */
export function MascotSheet() {
  return (
    <section
      aria-label="Planche de la mascotte"
      className="fixed inset-x-4 bottom-20 z-30 flex max-h-[70dvh] flex-col gap-6 overflow-auto rounded-3xl border border-separator bg-surface p-6 shadow-lg"
    >
      {['size-40', 'size-11'].map((size) => (
        <div className="flex flex-wrap items-end gap-8 pt-4" key={size}>
          {MOODS.map((mood) => (
            <Sample key={mood} title={mood}>
              <Bernard className={size} mood={mood} />
            </Sample>
          ))}
          {(['fired-up', 'happy'] as const).map((mood) => (
            <Sample key={mood} title={`${mood}, au travail`}>
              <Bernard className={size} mood={mood} working />
            </Sample>
          ))}
        </div>
      ))}
      <div className="flex flex-wrap items-end gap-8">
        <Sample title="chargement, ligne">
          <Loading size="line" />
        </Sample>
        <Sample title="chargement, bloc">
          <Loading size="block" />
        </Sample>
        <Sample title="en direct">
          <LiveDot />
        </Sample>
        <Sample title="étape en cours">
          <Peek className="h-6 w-10" mood="fired-up" />
        </Sample>
        <Sample title="étape laissée">
          <Peek className="h-6 w-10" mood="asleep" />
        </Sample>
      </div>
      {(['steps', 'tickets'] as const).map((of) => (
        <div className="flex flex-wrap items-end gap-8" key={of}>
          {PROGRESS.map(({ title, tones, current }) => (
            <Sample key={title} title={`${of}, ${title}`}>
              <ProgressDots of={of} steps={stepsOf(tones, current)}>
                {tones.map((tone, index) => (
                  <span className="grid size-6 place-items-center" key={index}>
                    <StepMark tone={tone} />
                  </span>
                ))}
              </ProgressDots>
            </Sample>
          ))}
        </div>
      ))}
      <div className="flex flex-wrap items-end gap-8">
        {PROGRESS.filter(({ title }) => ['en cours', 'échoué', 'livré'].includes(title)).map(({ title, tones }) => (
          <Sample key={title} title={`lancement, ${title}`}>
            <LaunchScene steps={stepsOf(tones)}>{null}</LaunchScene>
          </Sample>
        ))}
      </div>
    </section>
  )
}
