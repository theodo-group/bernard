import { AttemptRef } from '@bernard/contracts/step/attempt-ref'
import { Tooltip } from '@heroui/react'
import { useQuery } from '@tanstack/react-query'
import type { ToOptions } from '@tanstack/react-router'
import type { Subagent } from '#viewer/shared/api.ts'
import { subagentsQuery } from '#viewer/src/api.ts'
import { STATUS } from '#viewer/src/components/status.tsx'
import type { Tone } from '#viewer/src/components/tone.ts'
import { TooltipLink } from '#viewer/src/components/tooltip-link.tsx'
import { duration, useNow } from '#viewer/src/format.ts'
import { type AttemptTab, tabSearch } from '#viewer/src/run/attempt/tab.ts'
import { useRun } from '#viewer/src/run/current-run.ts'
import { type Attempt, attemptKey, supervisorLabel } from '#viewer/src/run/derive.ts'
import { machineUsageLabel } from '#viewer/src/run/usage.ts'

/** Opens an attempt in the drawer, on whichever page of the run the viewer is. */
export const attemptHref = (attempt: Attempt, tab: AttemptTab = 'log'): ToOptions => ({
  to: '.',
  search: (previous) => ({ ...previous, attempt: attemptKey(attempt), tab: tabSearch(tab) }),
})

/** How long an attempt took, or has taken so far. */
export const attemptDuration = (attempt: Attempt, now: number) =>
  duration({ from: attempt.startedAt, to: attempt.endedAt }, now)

const DOT: Record<Tone, string> = {
  default: 'bg-border',
  accent: 'bg-accent',
  success: 'bg-success',
  warning: 'bg-warning',
  danger: 'bg-danger',
}

const subagentTone = (subagent: Subagent): Tone =>
  subagent.status === 'completed' ? 'success' : subagent.status === 'running' ? 'accent' : 'danger'

const SYMBOL: Record<Tone, string> = { success: '✓', accent: '…', danger: '✗', default: '', warning: '' }

export function AttemptDot({ attempt }: { attempt: Attempt }) {
  const { live } = useRun()
  const running = attempt.status === 'running'
  const now = useNow(running)
  const { tone, label } = STATUS[attempt.status]
  const failure = attempt.outcome?.failureClass ?? attempt.error?.split('\n')[0]?.slice(0, 80)
  const { data: subagents = [] } = useQuery(
    subagentsQuery({ runId: attempt.run, attempt: attempt.id }, { running, enabled: attempt.kind === 'agent' }),
  )
  return (
    <>
      <Tooltip delay={150}>
        <TooltipLink
          aria-label={`${AttemptRef.labelOf(attempt)}, ${label}`}
          className="pointer-events-auto block cursor-pointer rounded-full p-0.5 focus-visible:outline-2 focus-visible:outline-accent"
          to={attemptHref(attempt)}
        >
          <span className={`block size-2.5 rounded-full ${DOT[tone]} ${running ? 'animate-pulse' : ''}`} />
        </TooltipLink>
        <Tooltip.Content className="max-w-md">
          <p className="font-medium">
            {attempt.rejoined ? 'rejoint ' : ''}#{attempt.attempt} · {label} · {attemptDuration(attempt, now)}
            {attempt.model && ` · ${attempt.model}`}
            {attempt.supervisor && ` · ${supervisorLabel(attempt)}`}
            {machineUsageLabel(attempt.usage) && ` · ${machineUsageLabel(attempt.usage)}`}
            {failure && (
              <span className="ms-1.5 rounded bg-danger/15 px-1 font-mono text-danger text-xs">{failure}</span>
            )}
          </p>
          {subagents.length > 0 && (
            <ul className="mt-1 font-mono text-xs">
              {subagents.map((subagent, index) => (
                // A session can launch the same agent twice; the stream keeps their order.
                <li key={index}>
                  {SYMBOL[subagentTone(subagent)]} {subagent.agent.replace(/^review-/, '')}
                  {subagent.durationMs !== undefined && ` · ${Math.round(subagent.durationMs / 1000)} s`}
                </li>
              ))}
            </ul>
          )}
        </Tooltip.Content>
      </Tooltip>
      {running && live && (
        <span className="whitespace-nowrap text-accent-soft-foreground text-xs tabular-nums">
          {attemptDuration(attempt, now)}
        </span>
      )}
    </>
  )
}
