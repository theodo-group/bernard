import { ListCheck } from '@gravity-ui/icons'
import { Tooltip } from '@heroui/react'
import { TooltipLink } from '#viewer/src/components/tooltip-link.tsx'
import type { PlacedDecision } from '#viewer/src/run/decisions/decisions.ts'
import { decisionStatuses, scopeOf } from '#viewer/src/run/decisions/filter.ts'
import { DECISION_STATUS } from './status.tsx'

/** How many decisions a step took, if any: opens the panel on them. */
export function DecisionsCounter({ decisions }: { decisions: PlacedDecision[] }) {
  if (decisions[0] === undefined) {
    return null
  }
  const scope = scopeOf(decisions[0])
  const statuses = decisionStatuses(decisions)
  const awaiting = statuses.find(({ key }) => key === 'awaiting')?.count
  const count = `${decisions.length} ${decisions.length === 1 ? 'décision' : 'décisions'}`
  const text = awaiting === undefined ? count : `${count}, ${awaiting} en attente`
  return (
    <Tooltip delay={150}>
      <TooltipLink
        aria-label={`${scope.split('/').at(-1)} : ${text}`}
        className={`pointer-events-auto flex h-6 cursor-pointer items-center gap-1 whitespace-nowrap rounded-full px-2 text-xs tabular-nums hover:underline focus-visible:outline-2 focus-visible:outline-accent ${awaiting === undefined ? 'bg-default' : 'bg-warning-soft text-warning-soft-foreground'}`}
        to={{ to: '.', search: (previous) => ({ ...previous, decisions: scope }), resetScroll: false }}
      >
        <ListCheck aria-hidden className="size-3.5" />
        {text}
      </TooltipLink>
      <Tooltip.Content>
        <ul>
          {statuses.map(({ key, count }) => (
            <li key={key}>
              {DECISION_STATUS[key].label} : {count}
            </li>
          ))}
        </ul>
      </Tooltip.Content>
    </Tooltip>
  )
}
