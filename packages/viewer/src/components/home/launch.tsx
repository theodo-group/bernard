import { Alert, Button, Card, Chip, Modal } from '@heroui/react'
import { Link } from '@tanstack/react-router'
import type { TFunction } from 'i18next'
import { useLayoutEffect, useRef } from 'react'
import { Trans, useTranslation } from 'react-i18next'
import { activeLaunch, type Launch, type LaunchState } from '#viewer/shared/actions.ts'
import { LaunchScene } from '#viewer/src/components/bernard/launch/scene.tsx'
import { Loading } from '#viewer/src/components/bernard/loading.tsx'
import { InlineCode } from '#viewer/src/components/inline-code.tsx'
import type { Tone } from '#viewer/src/components/tone.ts'
import { useFormat, useNow } from '#viewer/src/format.ts'
import { guideUrl } from '#viewer/src/run/guide.ts'
import { type Refused, useLaunches } from '#viewer/src/run/launch.tsx'
import { isTimed, type Mark, markOf, stepsOf } from './launch-steps.ts'

const STEPS: { state: LaunchState; label: (launch: Launch, t: TFunction) => string }[] = [
  { state: 'checking', label: (_, t) => t('launch.steps.checking') },
  {
    state: 'queued',
    label: ({ place }, t) =>
      place === undefined ? t('launch.steps.queued') : t('launch.steps.queuedAt', { place: place.place, of: place.of }),
  },
  { state: 'hosting', label: (_, t) => t('launch.steps.hosting') },
  {
    state: 'spawning',
    label: ({ pid }, t) => (pid === undefined ? t('launch.steps.spawning') : t('launch.steps.spawningPid', { pid })),
  },
  { state: 'booting', label: (_, t) => t('launch.steps.booting') },
  { state: 'started', label: (_, t) => t('launch.steps.started') },
]

const LAUNCH = {
  checking: { labelKey: 'launch.state.checking', tone: 'accent' },
  queued: { labelKey: 'launch.state.queued', tone: 'warning' },
  hosting: { labelKey: 'launch.state.checking', tone: 'accent' },
  spawning: { labelKey: 'launch.state.spawning', tone: 'accent' },
  booting: { labelKey: 'launch.state.booting', tone: 'accent' },
  started: { labelKey: 'launch.state.started', tone: 'success' },
  failed: { labelKey: 'launch.state.failed', tone: 'danger' },
} as const satisfies Record<LaunchState, { labelKey: string; tone: Tone }>

const MARK_TONE: Record<Mark, Tone | undefined> = {
  done: 'success',
  active: 'accent',
  failed: 'danger',
  todo: undefined,
}

const SPOKEN = {
  done: 'launch.mark.done',
  active: 'launch.mark.active',
  failed: 'launch.mark.failed',
  todo: 'launch.mark.todo',
} as const satisfies Record<Mark, string>

export function LaunchChip({ launch, refused }: { launch: Launch; refused?: Refused | undefined }) {
  const { t } = useTranslation()
  const { labelKey, tone } =
    refused === undefined ? LAUNCH[launch.state] : ({ labelKey: 'launch.state.refused', tone: 'danger' } as const)
  const place = refused === undefined && launch.state === 'queued' ? launch.place : undefined
  return (
    <Chip color={tone} size="sm" variant="soft">
      {activeLaunch(launch) && refused === undefined && <Loading size="line" />}
      <Chip.Label>
        {place === undefined ? t(labelKey) : t('launch.state.queuedAt', { place: place.place, of: place.of })}
      </Chip.Label>
    </Chip>
  )
}

function StepRow({ mark, label, time }: { mark: Mark; label: string; time: string }) {
  const { t } = useTranslation()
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
        <span className="sr-only">{t(SPOKEN[mark])}</span>
      </span>
      <span className="ms-auto whitespace-nowrap font-mono text-muted text-xs tabular-nums">{time}</span>
    </li>
  )
}

export function BootSteps({ launch, refused }: { launch: Launch; refused: Refused | undefined }) {
  const now = useNow(activeLaunch(launch) && refused === undefined)
  const { t } = useTranslation()
  const { duration } = useFormat()
  const shown = stepsOf(launch)
  const steps = STEPS.filter(({ state }) => shown.includes(state))
  return (
    <LaunchScene
      steps={steps.map(({ state, label }) => ({
        name: label(launch, t),
        tone: MARK_TONE[markOf(state, { launch, refused: refused !== undefined })],
      }))}
    >
      <ol className="flex flex-col gap-3">
        {steps.map(({ state, label }, index) => {
          const mark = markOf(state, { launch, refused: refused !== undefined })
          const next = shown[index + 1]
          const end = launch.at[next ?? 'started'] ?? launch.at.failed
          const time = !isTimed(state, mark) ? '' : duration({ from: launch.at[state], to: end }, now)
          return <StepRow key={state} label={label(launch, t)} mark={mark} time={time} />
        })}
      </ol>
    </LaunchScene>
  )
}

export function BootLog({ lines }: { lines: string[] }) {
  const box = useRef<HTMLPreElement>(null)
  const atEnd = useRef(true)
  const last = lines.at(-1)
  const { t } = useTranslation()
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
      {lines.length === 0 ? <span className="text-muted">{t('launch.noLog')}</span> : lines.join('\n')}
    </pre>
  )
}

export function RefusalAlert({ refused, feature }: { refused: Refused; feature?: string }) {
  const { t } = useTranslation()
  const title = refused.why === 'driven' ? t('launch.refusal.driven') : t('launch.refusal.refused')
  return (
    <Alert role="alert" status="danger">
      <Alert.Indicator />
      <Alert.Content>
        <Alert.Title>{feature === undefined ? title : t('launch.refusal.of', { feature, title })}</Alert.Title>
        <Alert.Description>
          <pre className="whitespace-pre-wrap font-mono text-xs">{refused.refused}</pre>
          {refused.guide !== undefined && (
            <a className="underline" href={guideUrl(refused.guide)} rel="noopener" target="_blank">
              {t('launch.refusal.guide')}
            </a>
          )}
        </Alert.Description>
      </Alert.Content>
    </Alert>
  )
}

export function StrandedDialog() {
  const { stranded, settleStranded } = useLaunches()
  const { t } = useTranslation()
  return (
    <Modal.Backdrop isOpen={stranded !== undefined} onOpenChange={(open) => open || settleStranded('cancel')}>
      <Modal.Container>
        <Modal.Dialog className="sm:max-w-lg">
          <Modal.CloseTrigger />
          <Modal.Header>
            <Modal.Heading>{t('launch.stranded.heading')}</Modal.Heading>
          </Modal.Header>
          <Modal.Body className="flex flex-col gap-4 text-sm">
            <pre className="whitespace-pre-wrap font-mono text-xs">{stranded?.refused.refused}</pre>
            {stranded?.refused.install !== undefined && (
              <p>
                <Trans
                  components={{ code: <InlineCode /> }}
                  i18nKey="launch.stranded.install"
                  values={{ install: stranded.refused.install }}
                />
              </p>
            )}
            <p>{t('launch.stranded.restartWarning')}</p>
          </Modal.Body>
          <Modal.Footer className="flex-wrap">
            <Button onPress={() => settleStranded('cancel')} variant="secondary">
              {t('launch.stranded.cancel')}
            </Button>
            <Button onPress={() => settleStranded('restart')} variant="danger">
              {t('launch.stranded.restart')}
            </Button>
            <Button onPress={() => settleStranded('retry')}>{t('launch.stranded.retry')}</Button>
          </Modal.Footer>
        </Modal.Dialog>
      </Modal.Container>
    </Modal.Backdrop>
  )
}

export function FailureAlert({ code }: { code: number | undefined }) {
  const { t } = useTranslation()
  return (
    <Alert role="alert" status="danger">
      <Alert.Indicator />
      <Alert.Content>
        <Alert.Title>{t('launch.failure.title', { code: code ?? '' })}</Alert.Title>
        <Alert.Description>{t('launch.failure.description')}</Alert.Description>
      </Alert.Content>
    </Alert>
  )
}

export function LaunchCard({ launch }: { launch: Launch }) {
  const now = useNow(activeLaunch(launch))
  const last = launch.log.at(-1)
  const { t } = useTranslation()
  const { duration } = useFormat()
  const since = duration({ from: launch.at.checking, to: undefined }, now)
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
          {launch.command === 'run'
            ? t('launch.card.ran', { duration: since })
            : t('launch.card.resumed', { duration: since })}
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
