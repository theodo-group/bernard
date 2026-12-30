import { getRouteApi, useNavigate } from '@tanstack/react-router'
import { DecisionsPanel } from '#viewer/src/components/decisions/panel.tsx'
import { type AttemptTab, asAttemptTab, tabSearch } from '#viewer/src/run/attempt/tab.ts'
import { useRun } from '#viewer/src/run/current-run.ts'
import { runDecisions } from '#viewer/src/run/decisions/decisions.ts'
import { AttemptDrawer } from './drawers.tsx'

const route = getRouteApi('/features/$feature')

export function RunDrawers() {
  const { attempt, tab, decisions } = route.useSearch()
  const { view } = useRun()
  // Without `from`, `.` is the page the viewer is on: closing a drawer keeps the tab.
  const navigate = useNavigate()
  const close = (drawer: 'attempt' | 'decisions') => () =>
    navigate({
      to: '.',
      search: (previous) => ({ ...previous, [drawer]: undefined, ...(drawer === 'attempt' && { tab: undefined }) }),
      resetScroll: false,
    })
  const select = (next: string) =>
    navigate({ to: '.', search: (previous) => ({ ...previous, attempt: next }), replace: true })
  const showTab = (next: AttemptTab) =>
    navigate({
      to: '.',
      search: (previous) => ({ ...previous, tab: tabSearch(next) }),
      replace: true,
      resetScroll: false,
    })
  const scopeTo = (scope: string | undefined) =>
    navigate({
      to: '.',
      search: (previous) => ({ ...previous, decisions: scope ?? true }),
      replace: true,
      resetScroll: false,
    })
  return (
    <>
      <AttemptDrawer
        attemptKey={attempt}
        onClose={close('attempt')}
        onSelect={select}
        onTab={showTab}
        tab={asAttemptTab(tab)}
      />
      <DecisionsPanel
        asked={decisions}
        attempt={attempt}
        decisions={runDecisions(view)}
        onClose={close('decisions')}
        onScope={scopeTo}
      />
    </>
  )
}
