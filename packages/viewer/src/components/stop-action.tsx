import { Button } from '@heroui/react'
import { useQuery } from '@tanstack/react-query'
import { useState } from 'react'
import { actionsQuery, drivenQuery, type Stopped, stopRun } from '#viewer/src/api.ts'
import { useRun } from '#viewer/src/run/current-run.ts'
import { RefusalAlert } from './launch.tsx'

type Refused = Extract<Stopped, { refused: string }>

export function StopAction() {
  const { live, view } = useRun()
  const { data: pipelines } = useQuery(actionsQuery)
  const { data: driven = [] } = useQuery(drivenQuery(pipelines !== undefined))
  const [stopped, setStopped] = useState<number>()
  const [refused, setRefused] = useState<Refused>()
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
        Arrêter
      </Button>
      {refused !== undefined && (
        <div className="w-full">
          <RefusalAlert refused={{ refused: refused.refused }} />
        </div>
      )}
    </>
  )
}
