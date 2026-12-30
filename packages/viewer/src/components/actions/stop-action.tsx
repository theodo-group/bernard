import { Button } from '@heroui/react'
import { useQuery } from '@tanstack/react-query'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { actionsQuery, drivenQuery, type Stopped, stopRun } from '#viewer/src/api.ts'
import { RefusalAlert } from '#viewer/src/components/home/launch.tsx'
import { useRun } from '#viewer/src/run/current-run.ts'

type Refused = Extract<Stopped, { refused: string }>

export function StopAction() {
  const { live, view } = useRun()
  const { data: pipelines } = useQuery(actionsQuery)
  const { data: driven = [] } = useQuery(drivenQuery(pipelines !== undefined))
  const [stopped, setStopped] = useState<number>()
  const [refused, setRefused] = useState<Refused>()
  const { t } = useTranslation()
  const feature = view.feature
  const driver = driven.find((one) => one.feature === feature)?.driver
  if (pipelines === undefined || feature === undefined || !live || driver === undefined) {
    return null
  }
  const stop = async () => {
    setStopped(driver.pid)
    setRefused(undefined)
    const sent = await stopRun({ feature }).catch((error: unknown): Stopped => ({ refused: String(error) }))
    if ('refused' in sent) {
      setRefused(sent)
      setStopped(undefined)
    }
  }
  return (
    <>
      <Button isPending={stopped === driver.pid} onPress={stop} size="sm" variant="danger-soft">
        {t('actions.stop')}
      </Button>
      {refused !== undefined && (
        <div className="w-full">
          <RefusalAlert refused={{ refused: refused.refused }} />
        </div>
      )}
    </>
  )
}
