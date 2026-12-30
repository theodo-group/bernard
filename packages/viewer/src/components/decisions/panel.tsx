import { Drawer } from '@heroui/react'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { SideDrawer } from '#viewer/src/components/side-drawer.tsx'
import type { PlacedDecision } from '#viewer/src/run/decisions/decisions.ts'
import { NO_DECISION_FILTER } from '#viewer/src/run/decisions/filter.ts'
import { decisionScopes, inScope, scopeLabel } from '#viewer/src/run/decisions/scope.ts'
import { DecisionsList } from './list.tsx'

function StepSelect({
  decisions,
  scope,
  onScope,
}: {
  decisions: PlacedDecision[]
  scope: string | undefined
  onScope: (scope: string | undefined) => void
}) {
  const { t } = useTranslation()
  const known = decisionScopes(decisions)
  const scopes =
    scope === undefined || known.some((one) => one.scope === scope) ? known : [...known, { scope, count: 0 }]
  return (
    <select
      aria-label={t('decisions.panel.step')}
      className="h-8 max-w-64 rounded-lg border border-[var(--field-border)] bg-field px-2 text-sm focus-visible:outline-2 focus-visible:outline-foreground"
      onChange={({ currentTarget }) => onScope(currentTarget.value === '' ? undefined : currentTarget.value)}
      value={scope ?? ''}
    >
      <option value="">{t('decisions.panel.allSteps', { count: decisions.length })}</option>
      {scopes.map((one) => (
        <option key={one.scope} value={one.scope}>
          {t('decisions.panel.scope', { scope: scopeLabel(one.scope), count: one.count })}
        </option>
      ))}
    </select>
  )
}

type Asked = true | string | undefined

function usePanelState({ asked, attempt }: { asked: Asked; attempt: string | undefined }) {
  const [filter, setFilter] = useState(NO_DECISION_FILTER)
  const [shown, setShown] = useState(asked)
  const [returnTo, setReturnTo] = useState(attempt)
  const [previous, setPrevious] = useState({ asked, attempt })
  if (asked !== previous.asked || attempt !== previous.attempt) {
    setPrevious({ asked, attempt })
    if (asked !== undefined) {
      setShown(asked)
    }
    if (asked !== undefined && previous.asked === undefined) {
      setFilter(NO_DECISION_FILTER)
      setReturnTo(undefined)
    }
    if (attempt !== undefined && previous.attempt === undefined) {
      setReturnTo(attempt)
    }
  }
  const narrow = (next: typeof filter) => {
    setFilter(next)
    setReturnTo(undefined)
  }
  return { filter, narrow, returnTo, scope: typeof shown === 'string' ? shown : undefined }
}

export function DecisionsPanel(props: {
  decisions: PlacedDecision[]
  asked: Asked
  attempt: string | undefined
  onScope: (scope: string | undefined) => void
  onClose: () => void
}) {
  const { t } = useTranslation()
  const { decisions, asked, attempt } = props
  const { filter, narrow, returnTo, scope } = usePanelState({ asked, attempt })
  return (
    <SideDrawer
      heading={<Drawer.Heading className="font-semibold text-lg tracking-tight">{t('decisions.title')}</Drawer.Heading>}
      onClose={props.onClose}
      open={asked !== undefined && attempt === undefined}
    >
      <DecisionsList
        decisions={inScope(decisions, scope)}
        filter={filter}
        onClear={() => {
          narrow(NO_DECISION_FILTER)
          props.onScope(undefined)
        }}
        onFilter={narrow}
        origin
        returnTo={returnTo}
        total={decisions.length}
      >
        <StepSelect
          decisions={decisions}
          onScope={(next) => {
            narrow(filter)
            props.onScope(next)
          }}
          scope={scope}
        />
      </DecisionsList>
    </SideDrawer>
  )
}
