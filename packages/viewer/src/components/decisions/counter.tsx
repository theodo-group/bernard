import { ListCheck } from '@gravity-ui/icons'
import { Tooltip } from '@heroui/react'
import type { TFunction } from 'i18next'
import { useTranslation } from 'react-i18next'
import { TooltipLink } from '#viewer/src/components/tooltip-link.tsx'
import { type PlacedDecision, STATUS_KEY } from '#viewer/src/run/decisions/decisions.ts'
import { decisionStatuses } from '#viewer/src/run/decisions/filter.ts'
import { scopeLabel, scopeOf } from '#viewer/src/run/decisions/scope.ts'

function countLabel({ total, awaiting }: { total: number; awaiting: number }, t: TFunction) {
  const count = t('decisions.count', { count: total })
  if (awaiting === 0) {
    return count
  }
  return awaiting === total
    ? t('decisions.counter.allAwaiting', { decisions: count })
    : t('decisions.counter.someAwaiting', { decisions: count, awaiting })
}

export function DecisionsCounter({ decisions }: { decisions: PlacedDecision[] }) {
  const { t } = useTranslation()
  if (decisions[0] === undefined) {
    return null
  }
  const scope = scopeOf(decisions[0])
  const statuses = decisionStatuses(decisions)
  const awaiting = statuses.find(({ status }) => status === 'awaiting')?.count ?? 0
  const label = countLabel({ total: decisions.length, awaiting }, t)
  return (
    <Tooltip delay={150}>
      <TooltipLink
        aria-label={t('decisions.counter.label', { scope: scopeLabel(scope), decisions: label })}
        className={`pointer-events-auto flex h-6 cursor-pointer items-center gap-1 whitespace-nowrap rounded-full px-2 text-xs tabular-nums hover:underline focus-visible:outline-2 focus-visible:outline-accent ${awaiting === 0 ? 'bg-default' : 'bg-warning-soft text-warning-soft-foreground'}`}
        to={{ to: '.', search: (previous) => ({ ...previous, decisions: scope }), resetScroll: false }}
      >
        <ListCheck aria-hidden className="size-3.5" />
        {label}
      </TooltipLink>
      <Tooltip.Content>
        <ul>
          {statuses.map(({ status, count }) => (
            <li key={status}>{t('decisions.counter.status', { status: t(STATUS_KEY[status]), count })}</li>
          ))}
        </ul>
      </Tooltip.Content>
    </Tooltip>
  )
}
