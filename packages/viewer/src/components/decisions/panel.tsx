import { Drawer } from '@heroui/react'
import { useState } from 'react'
import { SideDrawer } from '#viewer/src/components/side-drawer.tsx'
import type { PlacedDecision } from '#viewer/src/run/decisions/decisions.ts'
import { decisionScopes, inScope, NO_DECISION_FILTER, scopeLabel } from '#viewer/src/run/decisions/filter.ts'
import { DecisionsList } from './list.tsx'

function StepSelect(props: {
  decisions: PlacedDecision[]
  scope: string | undefined
  onScope: (scope: string | undefined) => void
}) {
  const scopes = decisionScopes(props.decisions)
  const unknown = props.scope !== undefined && !scopes.some(({ key }) => key === props.scope)
  return (
    <select
      aria-label="Étape"
      className="h-8 max-w-64 rounded-lg border border-[var(--field-border)] bg-field px-2 text-sm focus-visible:outline-2 focus-visible:outline-foreground"
      onChange={({ currentTarget }) => props.onScope(currentTarget.value === '' ? undefined : currentTarget.value)}
      value={props.scope ?? ''}
    >
      <option value="">Toutes les étapes ({props.decisions.length})</option>
      {[...scopes, ...(unknown && props.scope !== undefined ? [{ key: props.scope, count: 0 }] : [])].map(
        ({ key, count }) => (
          <option key={key} value={key}>
            {scopeLabel(key)} ({count})
          </option>
        ),
      )}
    </select>
  )
}

/** The run's decisions, or a step's: `asked` is what the address asks for, still there while an attempt covers the panel. */
export function DecisionsPanel(props: {
  decisions: PlacedDecision[]
  asked: true | string | undefined
  covered: boolean
  onScope: (scope: string | undefined) => void
  onClose: () => void
}) {
  const { decisions, asked } = props
  const [filter, setFilter] = useState(NO_DECISION_FILTER)
  const [last, setLast] = useState(asked)
  if (asked !== last) {
    setLast(asked)
    if (last === undefined) {
      setFilter(NO_DECISION_FILTER)
    }
  }
  const scope = typeof asked === 'string' ? asked : undefined
  return (
    <SideDrawer
      heading={<Drawer.Heading className="font-semibold text-lg tracking-tight">Décisions</Drawer.Heading>}
      onClose={props.onClose}
      open={asked !== undefined && !props.covered}
    >
      <DecisionsList
        decisions={inScope(decisions, scope)}
        filter={filter}
        onClear={() => {
          setFilter(NO_DECISION_FILTER)
          props.onScope(undefined)
        }}
        onFilter={setFilter}
        origin
        total={decisions.length}
      >
        <StepSelect decisions={decisions} onScope={props.onScope} scope={scope} />
      </DecisionsList>
    </SideDrawer>
  )
}
