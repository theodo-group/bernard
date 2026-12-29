import { ListCheck } from '@gravity-ui/icons'
import { Tooltip } from '@heroui/react'
import { TooltipLink } from '#viewer/src/components/tooltip-link.tsx'
import type { PlacedDecision } from '#viewer/src/run/decisions/decisions.ts'
import { decisionStatuses, STATUS_LABEL } from '#viewer/src/run/decisions/filter.ts'
import { scopeLabel, scopeOf } from '#viewer/src/run/decisions/scope.ts'

function countLabel({ total, awaiting }: { total: number; awaiting: number }) {
  const count = `${total} ${total === 1 ? 'décision' : 'décisions'}`
  if (awaiting === 0) {
    return count
  }
  return awaiting === total ? `${count} en attente` : `${count}, ${awaiting} en attente`
}

export function DecisionsCounter({ decisions }: { decisions: PlacedDecision[] }) {
  if (decisions[0] === undefined) {
    return null
  }
  const scope = scopeOf(decisions[0])
  const statuses = decisionStatuses(decisions)
  const awaiting = statuses.find(({ status }) => status === 'awaiting')?.count ?? 0
  const label = countLabel({ total: decisions.length, awaiting })
  return (
    <Tooltip delay={150}>
      <TooltipLink
        aria-label={`${scopeLabel(scope)} : ${label}`}
        className={`pointer-events-auto flex h-6 cursor-pointer items-center gap-1 whitespace-nowrap rounded-full px-2 text-xs tabular-nums hover:underline focus-visible:outline-2 focus-visible:outline-accent ${awaiting === 0 ? 'bg-default' : 'bg-warning-soft text-warning-soft-foreground'}`}
        to={{ to: '.', search: (previous) => ({ ...previous, decisions: scope }), resetScroll: false }}
      >
        <ListCheck aria-hidden className="size-3.5" />
        {label}
      </TooltipLink>
      <Tooltip.Content>
        <ul>
          {statuses.map(({ status, count }) => (
            <li key={status}>
              {STATUS_LABEL[status]} : {count}
            </li>
          ))}
        </ul>
      </Tooltip.Content>
    </Tooltip>
  )
}
