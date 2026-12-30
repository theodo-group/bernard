import { FileText } from '@gravity-ui/icons'
import { buttonVariants } from '@heroui/react'
import { Link } from '@tanstack/react-router'
import { useId } from 'react'
import { useTranslation } from 'react-i18next'
import { attemptHref } from '#viewer/src/components/attempt/attempt.tsx'
import { STATUS } from '#viewer/src/components/status.tsx'
import { type Attempt, attemptKey } from '#viewer/src/run/derive.ts'

export function InputHandoffs({ attempts, onOpen }: { attempts: Attempt[]; onOpen: () => void }) {
  const { t } = useTranslation()
  const label = useId()
  return (
    <nav aria-labelledby={label} className="flex flex-wrap items-center gap-2">
      <span className="text-muted text-sm" id={label}>
        {t('attempt.input.label', { count: attempts.length })}
      </span>
      {attempts.map((attempt) => {
        const { symbol, labelKey } = STATUS[attempt.status]
        const name = `${attempt.step} #${attempt.attempt}`
        return (
          <Link
            {...attemptHref(attempt, 'handoff')}
            aria-label={t('attempt.input.open', { attempt: name, status: t(labelKey) })}
            className={buttonVariants({ variant: 'secondary', size: 'sm', className: 'min-w-0 max-w-full font-mono' })}
            title={name}
            key={attemptKey(attempt)}
            onClick={onOpen}
            resetScroll={false}
          >
            <FileText aria-hidden="true" className="shrink-0" />
            <span aria-hidden="true">{symbol}</span>
            <span className="truncate">{attempt.step}</span>
            <span className="shrink-0">#{attempt.attempt}</span>
          </Link>
        )
      })}
    </nav>
  )
}
