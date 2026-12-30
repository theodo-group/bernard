import { Button } from '@heroui/react'
import { useQuery } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { actionsQuery, resumeRun, snapshotsQuery } from '#viewer/src/api.ts'
import { useRun } from '#viewer/src/run/current-run.ts'
import { useAct } from '#viewer/src/run/launch.tsx'
import { canResume } from '#viewer/src/run/waits.ts'

export function ResumeAction() {
  const { id, status, live, view, superseded, resuming } = useRun()
  const { data: pipelines } = useQuery(actionsQuery)
  const { data: snapshots = {} } = useQuery(snapshotsQuery(id, live))
  const feature = view.feature
  const { act, pending } = useAct(feature)
  const { t } = useTranslation()
  if (
    pipelines === undefined ||
    feature === undefined ||
    resuming !== undefined ||
    !canResume(status, { snapshots, superseded })
  ) {
    return null
  }
  return (
    <div className="flex flex-col items-start gap-2">
      <Button
        isPending={pending}
        onPress={() =>
          act({
            command: 'resume',
            target: feature,
            send: (launch, restartAttached) =>
              resumeRun({ launch, feature, ...(restartAttached && { restartAttached }) }),
            open: true,
          })
        }
        size="sm"
      >
        {t('actions.resume')}
      </Button>
    </div>
  )
}
