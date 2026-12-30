import { latestRun } from '@bernard/telemetry/runs/features'
import { Alert } from '@heroui/react'
import { useQuery } from '@tanstack/react-query'
import { Link } from '@tanstack/react-router'
import { useTranslation } from 'react-i18next'
import { runsQuery } from '#viewer/src/api.ts'

export function RunNotFound({ feature }: { feature: string }) {
  const { data: runs = [] } = useQuery(runsQuery)
  const newest = latestRun(runs, feature)
  const { t } = useTranslation()
  return (
    <div className="p-5">
      <Alert status="warning">
        <Alert.Indicator />
        <Alert.Content>
          <Alert.Title>{t('feature.notFound.title')}</Alert.Title>
          <Alert.Description>
            {newest ? (
              <Link params={{ feature }} search={{ run: undefined }} to="/features/$feature">
                {t('feature.notFound.newest', { feature, run: newest.id })}
              </Link>
            ) : (
              <Link to="/">{t('feature.notFound.back')}</Link>
            )}
          </Alert.Description>
        </Alert.Content>
      </Alert>
    </div>
  )
}
