import { Alert, Button, Card, Chip, Modal } from '@heroui/react'
import { Link } from '@tanstack/react-router'
import { useLayoutEffect, useRef } from 'react'
import { activeLaunch, type Launch, type LaunchState } from '#viewer/shared/actions.ts'
import { LaunchScene } from '#viewer/src/components/bernard/launch/scene.tsx'
import { Loading } from '#viewer/src/components/bernard/loading.tsx'
import type { Tone } from '#viewer/src/components/tone.ts'
import { duration, useNow } from '#viewer/src/format.ts'
import { guideUrl } from '#viewer/src/run/guide.ts'
import { type Refused, useLaunches } from '#viewer/src/run/launch.tsx'
import { type Mark, markOf, ORDER } from './launch-steps.ts'

const STEPS: { state: LaunchState; label: (launch: Launch) => string }[] = [
  { state: 'checking', label: () => 'Vérifications : tracker, accès, runner' },
  { state: 'spawning', label: ({ pid }) => `Démarrage du process${pid === undefined ? '' : ` (pid ${pid})`}` },
  { state: 'booting', label: () => 'Préparation du run' },
  { state: 'started', label: () => 'Ouverture du run' },
]

const LAUNCH: Record<LaunchState, { label: string; tone: Tone }> = {
  checking: { label: 'vérifications', tone: 'accent' },
  spawning: { label: 'démarrage', tone: 'accent' },
  booting: { label: 'préparation', tone: 'accent' },
  started: { label: 'démarré', tone: 'success' },
  failed: { label: 'échec du démarrage', tone: 'danger' },
}

const MARK_TONE: Record<Mark, Tone | undefined> = {
  done: 'success',
  active: 'accent',
  failed: 'danger',
  todo: undefined,
}

const SPOKEN: Record<Mark, string> = { done: 'terminé', active: 'en cours', failed: 'échec', todo: 'à venir' }

export function LaunchChip({ launch, refused }: { launch: Launch; refused?: Refused | undefined }) {
  const { label, tone } = refused === undefined ? LAUNCH[launch.state] : { label: 'refusé', tone: 'danger' as const }
  return (
    <Chip color={tone} size="sm" variant="soft">
      {activeLaunch(launch) && refused === undefined && <Loading size="line" />}
      <Chip.Label>{label}</Chip.Label>
    </Chip>
  )
}

function StepRow({ mark, label, time }: { mark: Mark; label: string; time: string }) {
  return (
    <li aria-current={mark === 'active' ? 'step' : undefined} className="flex items-center gap-3">
      <span aria-hidden className="flex size-5 items-center justify-center">
        {mark === 'active' && <Loading size="line" />}
        {mark === 'done' && <span className="text-success">✓</span>}
        {mark === 'failed' && <span className="text-danger">✗</span>}
        {mark === 'todo' && <span className="text-muted">○</span>}
      </span>
      <span className={mark === 'todo' ? 'text-muted' : ''}>
        {label}
        <span className="sr-only"> : {SPOKEN[mark]}</span>
      </span>
      <span className="ms-auto whitespace-nowrap font-mono text-muted text-xs tabular-nums">{time}</span>
    </li>
  )
}

export function BootSteps({ launch, refused }: { launch: Launch; refused: Refused | undefined }) {
  const now = useNow(activeLaunch(launch) && refused === undefined)
  return (
    <LaunchScene
      steps={STEPS.map(({ state, label }) => ({
        name: label(launch),
        tone: MARK_TONE[markOf(state, { launch, refused: refused !== undefined })],
      }))}
    >
      <ol className="flex flex-col gap-3">
        {STEPS.map(({ state, label }, index) => {
          const mark = markOf(state, { launch, refused: refused !== undefined })
          const next = ORDER[index + 1]
          const end = launch.at[next ?? 'started'] ?? launch.at.failed
          const time = state === 'started' || mark === 'todo' ? '' : duration({ from: launch.at[state], to: end }, now)
          return <StepRow key={state} label={label(launch)} mark={mark} time={time} />
        })}
      </ol>
    </LaunchScene>
  )
}

export function BootLog({ lines }: { lines: string[] }) {
  const box = useRef<HTMLPreElement>(null)
  const atEnd = useRef(true)
  const last = lines.at(-1)
  useLayoutEffect(() => {
    if (last !== undefined && atEnd.current) {
      box.current?.scrollTo({ top: box.current.scrollHeight })
    }
  }, [last])
  return (
    <pre
      aria-label="progress.log"
      className="max-h-[28rem] overflow-auto whitespace-pre-wrap rounded-lg bg-default p-3 font-mono text-xs"
      onScroll={({ currentTarget: { scrollTop, scrollHeight, clientHeight } }) => {
        atEnd.current = scrollHeight - scrollTop - clientHeight < 8
      }}
      ref={box}
      role="log"
    >
      {lines.length === 0 ? <span className="text-muted">Le process n’a encore rien écrit.</span> : lines.join('\n')}
    </pre>
  )
}

export function RefusalAlert({ refused, feature }: { refused: Refused; feature?: string }) {
  return (
    <Alert role="alert" status="danger">
      <Alert.Indicator />
      <Alert.Content>
        <Alert.Title>
          {feature !== undefined && `${feature} : `}
          {refused.why === 'driven' ? 'Un process pilote déjà cette feature' : 'Action refusée'}
        </Alert.Title>
        <Alert.Description>
          <pre className="whitespace-pre-wrap font-mono text-xs">{refused.refused}</pre>
          {refused.guide !== undefined && (
            <a className="underline" href={guideUrl(refused.guide)} rel="noopener" target="_blank">
              Voir la documentation
            </a>
          )}
        </Alert.Description>
      </Alert.Content>
    </Alert>
  )
}

export function StrandedDialog() {
  const { stranded, settleStranded } = useLaunches()
  return (
    <Modal.Backdrop isOpen={stranded !== undefined} onOpenChange={(open) => open || settleStranded('cancel')}>
      <Modal.Container>
        <Modal.Dialog className="sm:max-w-lg">
          <Modal.CloseTrigger />
          <Modal.Header>
            <Modal.Heading>Une étape tourne peut-être encore, hors de portée</Modal.Heading>
          </Modal.Header>
          <Modal.Body className="flex flex-col gap-4 text-sm">
            <pre className="whitespace-pre-wrap font-mono text-xs">{stranded?.refused.refused}</pre>
            {stranded?.refused.install !== undefined && (
              <p>
                Installe-le dans un terminal, puis réessaie : <code>{stranded.refused.install}</code>
              </p>
            )}
            <p>
              Relancer en attaché lance l’étape à nouveau : si l’ancienne tourne encore, les deux écrivent dans la copie
              de travail.
            </p>
          </Modal.Body>
          <Modal.Footer className="flex-wrap">
            <Button onPress={() => settleStranded('cancel')} variant="secondary">
              Annuler
            </Button>
            <Button onPress={() => settleStranded('restart')} variant="danger">
              Relancer en attaché
            </Button>
            <Button onPress={() => settleStranded('retry')}>Réessayer après installation</Button>
          </Modal.Footer>
        </Modal.Dialog>
      </Modal.Container>
    </Modal.Backdrop>
  )
}

export function FailureAlert({ code }: { code: number | undefined }) {
  return (
    <Alert role="alert" status="danger">
      <Alert.Indicator />
      <Alert.Content>
        <Alert.Title>Le process s’est arrêté avant de démarrer le run (code {code})</Alert.Title>
        <Alert.Description>Ses dernières lignes, dans le log, disent pourquoi.</Alert.Description>
      </Alert.Content>
    </Alert>
  )
}

export function LaunchCard({ launch }: { launch: Launch }) {
  const now = useNow(activeLaunch(launch))
  const last = launch.log.at(-1)
  return (
    <Card className="lift relative transition-shadow hover:shadow-md">
      <Card.Header className="flex-row flex-wrap items-baseline justify-start gap-x-3 gap-y-1 text-start">
        <Link
          className="after:absolute after:inset-0 after:rounded-3xl focus-visible:outline-none focus-visible:after:outline-2 focus-visible:after:outline-accent focus-visible:after:outline-offset-2"
          params={{ launchId: launch.id }}
          to="/launches/$launchId"
        >
          <Card.Title>{launch.feature}</Card.Title>
        </Link>
        <LaunchChip launch={launch} />
        <span className="text-muted text-xs tabular-nums">
          {launch.command === 'run' ? 'lancé' : 'repris'} il y a{' '}
          {duration({ from: launch.at.checking, to: undefined }, now)}
        </span>
      </Card.Header>
      {last !== undefined && (
        <Card.Content>
          <p className="truncate font-mono text-muted text-xs">› {last}</p>
        </Card.Content>
      )}
    </Card>
  )
}
