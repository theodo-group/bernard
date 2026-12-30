import { Button, Dropdown } from '@heroui/react'
import { useQuery } from '@tanstack/react-query'
import { Link } from '@tanstack/react-router'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { actionsQuery, resumeRun, snapshotsQuery } from '#viewer/src/api.ts'
import { Loading } from '#viewer/src/components/bernard/loading.tsx'
import { useRun } from '#viewer/src/run/current-run.ts'
import { useAct } from '#viewer/src/run/launch.tsx'
import { enabledActions, retryEvent, retrySteps, type WaitAction, waitActions } from '#viewer/src/run/waits.ts'
import { AllowButton } from './allowance.tsx'
import { WaitDialogs } from './wait-dialogs.tsx'

function ProgressNote(props: {
  booting: ReturnType<typeof useAct>['booting']
  live: boolean
  inbox: boolean
  resuming: unknown
}) {
  const { booting, live, inbox, resuming } = props
  const { t } = useTranslation()
  return (
    <>
      {booting !== undefined && (
        <Link
          className="flex items-center gap-2 rounded text-accent text-xs hover:underline focus-visible:outline-2 focus-visible:outline-accent"
          params={{ launchId: booting.id }}
          to="/launches/$launchId"
        >
          <Loading size="line" />
          {t('actions.starting')}
        </Link>
      )}
      {live && booting === undefined && (
        <span className="text-muted text-xs">{inbox ? t('actions.inbox') : t('actions.driven')}</span>
      )}
      {resuming !== undefined && booting === undefined && (
        <span className="text-muted text-xs">{t('actions.resuming')}</span>
      )}
    </>
  )
}

export function WaitActions({ ticket }: { ticket?: string | undefined }) {
  const { id, live, inbox, view, superseded, resuming } = useRun()
  const { data: pipelines } = useQuery(actionsQuery)
  const { data: snapshots } = useQuery(snapshotsQuery(id, live))
  const [open, setOpen] = useState<'request-changes' | 'answer' | 'allow'>()
  const { t } = useTranslation()
  const feature = view.feature
  const { act, pending, booting } = useAct(feature)
  const waiting = snapshots?.[ticket === undefined ? 'feature' : `ticket-${ticket}`]?.waiting
  const actions = waitActions(waiting, { superseded, ticket })
  if (pipelines === undefined || feature === undefined || waiting === undefined || actions.length === 0) {
    return null
  }
  const send = (event: Parameters<typeof resumeRun>[0]['event']) => {
    setOpen(undefined)
    return act({
      command: 'resume',
      target: feature,
      send: (launch, restartAttached) =>
        resumeRun({
          launch,
          feature,
          ...(ticket !== undefined && { ticket }),
          event,
          ...(restartAttached && { restartAttached }),
        }),
      open: !inbox,
      toastRefusal: inbox,
    })
  }
  const steps = retrySteps(waiting, { ticket })
  const enabled = enabledActions(actions, { live, inbox, busy: pending || resuming !== undefined })
  const disabled = (action: WaitAction) => !enabled.includes(action)
  return (
    <div className="flex w-full flex-col gap-2">
      <div className="flex flex-wrap items-center gap-2">
        {actions.includes('approve') && (
          <Button isDisabled={disabled('approve')} onPress={() => send({ type: 'gate.approved' })} size="sm">
            {t('actions.approve')}
          </Button>
        )}
        {actions.includes('request-changes') && (
          <Button
            isDisabled={disabled('request-changes')}
            onPress={() => setOpen('request-changes')}
            size="sm"
            variant="secondary"
          >
            {t('actions.requestChanges')}
          </Button>
        )}
        {actions.includes('merged') && (
          <Button
            isDisabled={disabled('merged')}
            onPress={() => send({ type: 'pr.merged' })}
            size="sm"
            variant="secondary"
          >
            {t('actions.merged')}
          </Button>
        )}
        {actions.includes('retry') && (
          <>
            <Button isDisabled={disabled('retry')} onPress={() => send(retryEvent())} size="sm">
              {t('actions.retry')}
            </Button>
            {steps.length > 0 && (
              <Dropdown>
                <Button isDisabled={disabled('retry')} size="sm" variant="secondary">
                  {t('actions.retryFrom')}
                </Button>
                <Dropdown.Popover>
                  <Dropdown.Menu
                    aria-label={t('actions.retryFromLabel')}
                    onAction={(step) => send(retryEvent(String(step)))}
                  >
                    {steps.map((step) => (
                      <Dropdown.Item id={step} key={step} textValue={step}>
                        {step}
                      </Dropdown.Item>
                    ))}
                  </Dropdown.Menu>
                </Dropdown.Popover>
              </Dropdown>
            )}
            {waiting.on === 'retry' && (waiting.reason ?? waiting.error) && (
              <span className="font-mono text-muted text-xs">{waiting.reason ?? waiting.error}</span>
            )}
          </>
        )}
        <AllowButton actions={actions} disabled={disabled('allow')} onOpen={() => setOpen('allow')} />
        {actions.includes('answer') && (
          <Button isDisabled={disabled('answer')} onPress={() => setOpen('answer')} size="sm">
            {t('actions.answer')}
          </Button>
        )}
        <ProgressNote booting={booting} inbox={inbox} live={live} resuming={resuming} />
      </div>
      <WaitDialogs onClose={() => setOpen(undefined)} onSend={send} open={open} waiting={waiting} />
    </div>
  )
}
