import { Card, Table, ToggleButton, ToggleButtonGroup } from '@heroui/react'
import { createFileRoute } from '@tanstack/react-router'
import { useTranslation } from 'react-i18next'
import { attemptDuration, attemptHref } from '#viewer/src/components/attempt/attempt.tsx'
import { StatusChip } from '#viewer/src/components/status.tsx'
import { WorkTotal } from '#viewer/src/components/work-total.tsx'
import { useFormat, useNow } from '#viewer/src/format.ts'
import { useRun } from '#viewer/src/run/current-run.ts'
import { type Attempt, attemptKey, reasonOf } from '#viewer/src/run/derive.ts'
import { usageLabel } from '#viewer/src/run/usage.ts'
import { workAround } from '#viewer/src/run/work.ts'

/** Whose attempts, and which results, the table keeps. */
interface AttemptsSearch {
  /** `feature`, or a ticket's id. */
  of?: string
  result?: 'failed' | 'running'
}

// The search parser reads `?of=01` as a string but `?of=1` as a number: an id is either.
const asId = (value: unknown) => (typeof value === 'string' || typeof value === 'number' ? String(value) : undefined)

export const Route = createFileRoute('/features/$feature/attempts')({
  validateSearch: (search: Record<string, unknown>): AttemptsSearch => ({
    of: asId(search.of),
    result: search.result === 'failed' || search.result === 'running' ? search.result : undefined,
  }),
  component: AttemptsPage,
})

const RESULTS: Record<NonNullable<AttemptsSearch['result']>, (attempt: Attempt) => boolean> = {
  failed: (a) => a.status === 'failed' || a.status === 'crashed' || a.status === 'blocked',
  running: (a) => a.status === 'running',
}

/** Every attempt of the run, newest first: one harness session or command each. */
function AttemptsPage() {
  const { t } = useTranslation()
  const format = useFormat()
  const { clock } = format
  const { view, live } = useRun()
  const chained = view.runs.length > 1
  const { of, result } = Route.useSearch()
  const navigate = Route.useNavigate()
  const now = useNow(live)
  const attempts = [...view.attempts]
    .reverse()
    .filter((a) => of === undefined || (a.ticket ?? 'feature') === of)
    .filter((a) => result === undefined || RESULTS[result](a))
  const filter = (search: AttemptsSearch) => navigate({ search: (previous) => ({ ...previous, ...search }) })
  return (
    <Card>
      <Card.Header>
        <Card.Title>{t('attempt.page.title')}</Card.Title>
        <Card.Description>{t('attempt.page.description')}</Card.Description>
      </Card.Header>
      <Card.Content className="flex flex-col gap-3">
        <div className="flex flex-wrap gap-3">
          <Filter
            label={t('attempt.page.filters.ticket')}
            onChange={(key) => filter({ of: key })}
            options={[
              { id: 'feature', label: 'feature' },
              ...view.tickets.map((ticket) => ({
                id: ticket.id,
                label: ticket.title ? `${ticket.id} · ${ticket.title}` : ticket.id,
              })),
            ]}
            value={of}
          />
          <Filter
            label={t('attempt.page.filters.result')}
            onChange={(key) => filter({ result: key === 'failed' || key === 'running' ? key : undefined })}
            options={[
              { id: 'failed', label: t('attempt.page.filters.failed') },
              { id: 'running', label: t('attempt.page.filters.running') },
            ]}
            value={result}
          />
        </div>
        <Table variant="secondary">
          <Table.ScrollContainer>
            <Table.Content aria-label={t('attempt.page.table')} className="min-w-[64rem]">
              <Table.Header>
                <Table.Column>{t('attempt.page.columns.start')}</Table.Column>
                {chained && <Table.Column>{t('attempt.page.columns.run')}</Table.Column>}
                <Table.Column>{t('attempt.page.columns.ticket')}</Table.Column>
                <Table.Column isRowHeader>{t('attempt.page.columns.step')}</Table.Column>
                <Table.Column>{t('attempt.page.columns.result')}</Table.Column>
                <Table.Column>{t('attempt.page.columns.why')}</Table.Column>
                <Table.Column>{t('attempt.page.columns.duration')}</Table.Column>
                <Table.Column>{t('attempt.page.columns.before')}</Table.Column>
                <Table.Column>{t('attempt.page.columns.after')}</Table.Column>
                <Table.Column>{t('attempt.page.columns.usage')}</Table.Column>
              </Table.Header>
              <Table.Body
                renderEmptyState={() => (
                  <p className="p-4 text-center text-muted italic">
                    {view.attempts.length === 0 ? t('attempt.page.none') : t('attempt.page.noMatch')}
                  </p>
                )}
              >
                {attempts.map((attempt) => {
                  const reason = reasonOf(attempt, t)
                  const around = workAround(view, attempt)
                  return (
                    <Table.Row
                      className="cursor-pointer"
                      href={attemptHref(attempt)}
                      id={attemptKey(attempt)}
                      key={attemptKey(attempt)}
                    >
                      <Table.Cell className="text-muted tabular-nums">{clock(attempt.startedAt)}</Table.Cell>
                      {chained && <Table.Cell className="font-mono text-muted text-xs">{attempt.run}</Table.Cell>}
                      <Table.Cell className="font-mono">{attempt.ticket ?? t('common.lane.feature')}</Table.Cell>
                      <Table.Cell className="font-mono">
                        {attempt.step} #{attempt.attempt}
                      </Table.Cell>
                      <Table.Cell>
                        <StatusChip live={attempt.status === 'running'} status={attempt.status} />
                      </Table.Cell>
                      <Table.Cell className="max-w-[32rem] text-muted text-xs">
                        {reason.length > 220 ? `${reason.slice(0, 220)}…` : reason}
                      </Table.Cell>
                      <Table.Cell className="whitespace-nowrap text-muted tabular-nums">
                        {attemptDuration(attempt, { now, format })}
                      </Table.Cell>
                      <Table.Cell className="text-muted tabular-nums">
                        <WorkTotal around={around} now={now} side="before" />
                      </Table.Cell>
                      <Table.Cell className="text-muted tabular-nums">
                        <WorkTotal around={around} now={now} side="after" />
                      </Table.Cell>
                      <Table.Cell className="text-muted tabular-nums">{usageLabel(attempt.usage, format)}</Table.Cell>
                    </Table.Row>
                  )
                })}
              </Table.Body>
            </Table.Content>
          </Table.ScrollContainer>
        </Table>
      </Card.Content>
    </Card>
  )
}

/** One filter of the table: all, or one of its options. */
function Filter(props: {
  label: string
  options: { id: string; label: string }[]
  value: string | undefined
  onChange: (value: string | undefined) => void
}) {
  const { t } = useTranslation()
  const all = '__all__'
  return (
    <ToggleButtonGroup
      aria-label={props.label}
      disallowEmptySelection
      onSelectionChange={(keys) => {
        const [key] = [...keys]
        props.onChange(key === all || typeof key !== 'string' ? undefined : key)
      }}
      selectedKeys={[props.value ?? all]}
      selectionMode="single"
      size="sm"
    >
      {[{ id: all, label: t('attempt.page.filters.all') }, ...props.options].map(({ id, label }, index) => (
        <ToggleButton className="font-mono" id={id} key={id}>
          {index > 0 && <ToggleButtonGroup.Separator />}
          {label}
        </ToggleButton>
      ))}
    </ToggleButtonGroup>
  )
}
