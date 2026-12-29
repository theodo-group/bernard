import { Button } from '@heroui/react'
import { type ErrorComponentProps, Link } from '@tanstack/react-router'
import { useTranslation } from 'react-i18next'
import { Bernard } from './bernard.tsx'

export function ErrorPage({ error }: ErrorComponentProps) {
  const { t } = useTranslation()
  return (
    <div className="grid flex-1 place-items-center p-8 text-center" role="alert">
      <div className="rise flex max-w-md flex-col items-center gap-3">
        <Bernard className="size-44" mood="crying" />
        <h2 className="font-semibold text-xl tracking-tight">{t('errors.crash.title')}</h2>
        <p className="text-muted text-sm">{t('errors.crash.description')}</p>
        <div className="flex items-center gap-4 pt-1">
          <Button onPress={() => window.location.reload()}>{t('errors.crash.reload')}</Button>
          <Link className="text-sm underline underline-offset-4" to="/">
            {t('errors.home')}
          </Link>
        </div>
        <details className="pt-2 text-muted text-xs">
          <summary className="cursor-pointer">{t('errors.crash.detail')}</summary>
          <pre className="mt-2 whitespace-pre-wrap text-start font-mono">
            {error instanceof Error ? error.message : String(error)}
          </pre>
        </details>
      </div>
    </div>
  )
}
