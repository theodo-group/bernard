import { useQuery } from '@tanstack/react-query'
import type { ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { runsQuery } from '#viewer/src/api.ts'
import { SlowBadge } from '#viewer/src/components/slow-badge.tsx'
import { StatusChip } from '#viewer/src/components/status.tsx'
import { WorkTotal } from '#viewer/src/components/work-total.tsx'
import { useFormat } from '#viewer/src/format.ts'
import { useRun } from '#viewer/src/run/current-run.ts'
import { type Attempt, supervisorLabel } from '#viewer/src/run/derive.ts'
import { usageLabel } from '#viewer/src/run/usage.ts'
import { workAround } from '#viewer/src/run/work.ts'
import { attemptDuration } from './attempt.tsx'

export function AttemptMeta({ attempt, running, now }: { attempt: Attempt; running: boolean; now: number }) {
  const { t } = useTranslation()
  const format = useFormat()
  const { t } = useTranslation()
  const { activityLabel, clock } = format
  const { view } = useRun()
  const usage = usageLabel(attempt.usage, format)
  const around = workAround(view, attempt)
  const { data: runs } = useQuery(runsQuery)
  const live = running
    ? runs?.find((run) => run.id === attempt.run)?.actors.find((actor) => actor.attempt?.id === attempt.id)?.attempt
    : undefined
  const activity = live && activityLabel(live, now)
  return (
    <div className="flex flex-wrap items-center gap-x-5 gap-y-2 rounded-xl bg-surface-secondary px-4 py-3 text-sm">
      <StatusChip live={running} status={attempt.status} />
      <Meta label={t('attempt.meta.environment')}>
        <span className="font-mono">{attempt.where}</span>
      </Meta>
      {attempt.supervisor && (
        <Meta label={t('attempt.meta.supervisor')}>
          <span className="font-mono">{supervisorLabel(attempt, t)}</span>
        </Meta>
      )}
      {attempt.rejoined && (
        <Meta label={t('attempt.meta.resume')}>{t('attempt.rejoined', { attempt: attempt.attempt })}</Meta>
      )}
      <Meta label={t('attempt.meta.start')}>{clock(attempt.startedAt)}</Meta>
      <Meta label={t('attempt.meta.duration')}>{attemptDuration(attempt, { now, format })}</Meta>
      {activity && <Meta label={t('attempt.meta.activity')}>{activity}</Meta>}
      {live && <SlowBadge attempt={live} now={now} />}
      {around.before.length + around.after.length > 0 && (
        <Meta label={t('attempt.meta.orchestrator')}>
          <WorkTotal around={around} now={now} />
        </Meta>
      )}
      {attempt.model && (
        <Meta label={t('attempt.meta.model')}>
          <span className="font-mono">{attempt.model}</span>
        </Meta>
      )}
      {attempt.exitCode !== undefined && (
        <Meta label={t('attempt.meta.exit')}>
          <span className="font-mono">{t('attempt.meta.exitCode', { code: attempt.exitCode })}</span>
        </Meta>
      )}
      {usage && <Meta label={t('attempt.meta.usage')}>{usage}</Meta>}
      {attempt.usage?.machine && (
        <Meta label={t('attempt.meta.measure')}>
          <span className="font-mono">
            {attempt.usage.machine.runner} · {attempt.usage.machine.platform} · {attempt.usage.machine.method}
          </span>
        </Meta>
      )}
    </div>
  )
}

function Meta({ label, children }: { label: string; children: ReactNode }) {
  return (
    <span className="flex flex-col">
      <span className="text-[10px] text-muted uppercase tracking-wider">{label}</span>
      <span className="tabular-nums">{children}</span>
    </span>
  )
}
