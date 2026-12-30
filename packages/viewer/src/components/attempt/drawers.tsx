import { ActorId } from '@bernard/contracts/actor-id'
import { Alert, Drawer, Tabs } from '@heroui/react'
import { useQuery } from '@tanstack/react-query'
import { useEffect, useRef, useState } from 'react'
import { attemptLogUrl, subagentsQuery } from '#viewer/src/api.ts'
import { DecisionsList } from '#viewer/src/components/decisions/list.tsx'
import { LaneBadge } from '#viewer/src/components/graph/pipeline.tsx'
import { SideDrawer } from '#viewer/src/components/side-drawer.tsx'
import { LiveDot, STATUS } from '#viewer/src/components/status.tsx'
import type { Tone } from '#viewer/src/components/tone.ts'
import { useNow } from '#viewer/src/format.ts'
import { inputAttempts } from '#viewer/src/run/attempt/input-attempts.ts'
import { type AttemptTab, asAttemptTab } from '#viewer/src/run/attempt/tab.ts'
import { useRun } from '#viewer/src/run/current-run.ts'
import { runDecisions } from '#viewer/src/run/decisions/decisions.ts'
import { NO_DECISION_FILTER } from '#viewer/src/run/decisions/filter.ts'
import { type Attempt, attemptKey, reasonOf } from '#viewer/src/run/derive.ts'
import { NO_FILTER } from '#viewer/src/run/log-filter.ts'
import { useTail } from '#viewer/src/run/tail.ts'
import { AttemptMeta } from './attempt-meta.tsx'
import { HandoffView } from './handoff-view.tsx'
import { InputHandoffs } from './input-handoffs.tsx'
import { LogPanel } from './log-panel.tsx'
import { ReviewTable } from './review.tsx'
import { reviewOf } from './review-rows.ts'
import { SubagentsTable } from './subagents-table.tsx'

/** The last defined value: what a drawer keeps showing while it slides out. */
function useLastDefined<T>(value: T | undefined): T | undefined {
  const [last, setLast] = useState(value)
  if (value !== undefined && value !== last) {
    setLast(value)
  }
  return value ?? last
}

/** An attempt's readable log, followed live, with what it is: its step, its result and its subagents. */
export function AttemptDrawer(props: {
  attemptKey: string | undefined
  tab: AttemptTab
  onClose: () => void
  onSelect: (attemptKey: string) => void
  onTab: (tab: AttemptTab) => void
}) {
  const { view } = useRun()
  const shown = useLastDefined(props.attemptKey)
  const tab = useLastDefined(props.attemptKey === undefined ? undefined : props.tab) ?? 'log'
  const body = useRef<HTMLElement>(null)
  const attempt = view.attempts.find((a) => attemptKey(a) === shown)
  const siblings = attempt ? view.attempts.filter((a) => a.ticket === attempt.ticket && a.step === attempt.step) : []
  const index = attempt ? siblings.indexOf(attempt) : -1
  const previous = siblings[index - 1]
  const next = siblings[index + 1]
  useArrowKeys({
    enabled: props.attemptKey !== undefined,
    left: previous && attemptKey(previous),
    right: next && attemptKey(next),
    onSelect: props.onSelect,
  })
  return (
    <SideDrawer
      heading={
        <Drawer.Heading className="flex flex-wrap items-center gap-2.5 text-lg">
          {attempt ? (
            <>
              <LaneBadge>{ActorId.nameOf(attempt.ticket)}</LaneBadge>
              <span className="font-semibold tracking-tight">{attempt.step}</span>
              {siblings.length > 1 ? (
                <AttemptTabs attempts={siblings} onSelect={props.onSelect} selected={attempt} />
              ) : (
                <span className="font-mono text-muted text-sm">#{attempt.attempt}</span>
              )}
            </>
          ) : (
            <span className="font-mono">{shown}</span>
          )}
        </Drawer.Heading>
      }
      onClose={props.onClose}
      open={props.attemptKey !== undefined}
    >
      {shown && attempt ? (
        // Warning: the body remounts with the attempt, so the button that opens another one leaves the focus here first, or it falls out of the drawer.
        <section aria-label={`${attempt.step} #${attempt.attempt}`} className="outline-none" ref={body} tabIndex={-1}>
          <AttemptBody
            attempt={attempt}
            key={attemptKey(attempt)}
            onLeave={() => {
              body.current?.focus({ preventScroll: true })
              body.current?.scrollIntoView({ block: 'start' })
            }}
            onTab={props.onTab}
            tab={tab}
          />
        </section>
      ) : (
        <p className="text-muted italic">Session absente de la trace.</p>
      )}
    </SideDrawer>
  )
}

const isTyping = (target: EventTarget | null) =>
  target instanceof HTMLElement &&
  (target.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName))

function useArrowKeys(props: {
  enabled: boolean
  left: string | undefined
  right: string | undefined
  onSelect: (attemptKey: string) => void
}) {
  const { enabled, left, right, onSelect } = props
  useEffect(() => {
    if (!enabled) {
      return
    }
    const onKeyDown = (event: KeyboardEvent) => {
      if (!isPlainKey(event)) {
        return
      }
      const target = event.key === 'ArrowLeft' ? left : event.key === 'ArrowRight' ? right : undefined
      if (target !== undefined) {
        event.preventDefault()
        onSelect(target)
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [enabled, left, right, onSelect])
}

function isPlainKey(event: KeyboardEvent) {
  if (event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) {
    return false
  }
  return !isTyping(event.target)
}

const TONE_TEXT: Record<Tone, string> = {
  default: 'text-muted',
  accent: 'text-accent',
  success: 'text-success',
  warning: 'text-warning',
  danger: 'text-danger',
}

function AttemptTabs(props: { attempts: Attempt[]; selected: Attempt; onSelect: (attemptKey: string) => void }) {
  return (
    <Tabs
      className="text-sm"
      onSelectionChange={(key) => props.onSelect(String(key))}
      selectedKey={attemptKey(props.selected)}
    >
      <Tabs.ListContainer className="max-w-full overflow-x-auto">
        <Tabs.List aria-label="Tentatives de l’étape" className="w-max">
          {props.attempts.map((attempt, index) => {
            const { symbol, tone, label } = STATUS[attempt.status]
            const resumed = index > 0 && props.attempts[index - 1]?.run !== attempt.run
            return (
              <Tabs.Tab
                aria-label={`#${attempt.attempt}, ${label}${resumed ? `, run ${attempt.run}` : ''}`}
                className="w-auto gap-1 px-2.5 font-mono"
                id={attemptKey(attempt)}
                key={attemptKey(attempt)}
              >
                {resumed && <span className="text-muted">↻</span>}
                <span className={TONE_TEXT[tone]}>{attempt.status === 'running' ? <LiveDot /> : symbol}</span>#
                {attempt.attempt}
                <Tabs.Indicator />
              </Tabs.Tab>
            )
          })}
        </Tabs.List>
      </Tabs.ListContainer>
    </Tabs>
  )
}

function ReasonAlert({ attempt, reason }: { attempt: Attempt; reason: string }) {
  return (
    <Alert status={attempt.status === 'failed' || attempt.status === 'crashed' ? 'danger' : 'default'}>
      <Alert.Indicator />
      <Alert.Content>
        <Alert.Title>
          {attempt.failures?.length && !attempt.outcome?.error ? 'Pourquoi cette étape' : 'Résultat'}
        </Alert.Title>
        <Alert.Description>
          {reason.includes('\n') ? (
            <ul className="list-disc ps-4">
              {reason
                .split('\n')
                .filter((line) => line.trim() !== '')
                .map((line, index) => (
                  // The lines never reorder: their position is a stable key.
                  <li key={index}>{line}</li>
                ))}
            </ul>
          ) : (
            <span className="whitespace-pre-wrap">{reason}</span>
          )}
        </Alert.Description>
      </Alert.Content>
    </Alert>
  )
}

const keepLine = (line: string) => line

function AttemptBody(props: {
  attempt: Attempt
  tab: AttemptTab
  onTab: (tab: AttemptTab) => void
  onLeave: () => void
}) {
  const { attempt, tab, onTab, onLeave } = props
  const running = attempt.status === 'running'
  const now = useNow(running)
  const log = useTail(attemptLogUrl(attempt.run, attempt.id), { parse: keepLine })
  const { data: subagents = [] } = useQuery(
    subagentsQuery({ runId: attempt.run, attempt: attempt.id }, { running, enabled: attempt.kind === 'agent' }),
  )
  const { view } = useRun()
  const decisions = runDecisions(view).filter(({ from }) => from === attemptKey(attempt))
  const hasTabs = attempt.kind === 'agent' || attempt.handoff !== undefined || decisions.length > 0
  const [filter, setFilter] = useState(NO_FILTER)
  const [decisionFilter, setDecisionFilter] = useState(NO_DECISION_FILTER)
  const review = reviewOf(attempt.handoff, subagents)
  const reason = reasonOf(attempt)
  const inputs = inputAttempts(view, attempt)

  const logPanel = <LogPanel filter={filter} items={log.items} onFilter={setFilter} running={running} />

  return (
    <div className="rise flex flex-col gap-5">
      <AttemptMeta attempt={attempt} now={now} running={running} />

      {inputs.length > 0 && <InputHandoffs attempts={inputs} onOpen={onLeave} />}

      {reason && <ReasonAlert attempt={attempt} reason={reason} />}

      {review && <ReviewTable review={review} />}

      {!review && subagents.length > 0 && <SubagentsTable subagents={subagents} />}

      {hasTabs ? (
        <Tabs
          onSelectionChange={(key) => onTab(asAttemptTab(key))}
          selectedKey={tab === 'handoff' && attempt.handoff === undefined ? 'log' : tab}
          variant="secondary"
        >
          <Tabs.ListContainer>
            <Tabs.List aria-label="Vues de la session" className="w-max">
              <Tabs.Tab className="w-auto" id="log">
                Log
                <Tabs.Indicator />
              </Tabs.Tab>
              {attempt.handoff !== undefined && (
                <Tabs.Tab className="w-auto" id="handoff">
                  Handoff
                  <Tabs.Indicator />
                </Tabs.Tab>
              )}
              <Tabs.Tab className="w-auto gap-1.5" id="decisions">
                Décisions <span className="text-muted text-xs tabular-nums">{decisions.length}</span>
                <Tabs.Indicator />
              </Tabs.Tab>
            </Tabs.List>
          </Tabs.ListContainer>
          <Tabs.Panel className="pt-3" id="log">
            {logPanel}
          </Tabs.Panel>
          {attempt.handoff !== undefined && (
            <Tabs.Panel className="pt-3" id="handoff">
              <HandoffView handoff={attempt.handoff} />
            </Tabs.Panel>
          )}
          <Tabs.Panel className="pt-3" id="decisions">
            <DecisionsList
              decisions={decisions}
              filter={decisionFilter}
              onClear={() => setDecisionFilter(NO_DECISION_FILTER)}
              onFilter={setDecisionFilter}
              origin={false}
            />
          </Tabs.Panel>
        </Tabs>
      ) : (
        logPanel
      )}
    </div>
  )
}
