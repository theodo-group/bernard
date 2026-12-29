import { Severity } from '@bernard/contracts/handoffs/review'
import { Chip, Table, Tooltip } from '@heroui/react'
import type { TFunction } from 'i18next'
import { useTranslation } from 'react-i18next'
import { type Finding, type Review, reviewerRows, reviewTotals, SPECIALITY } from './review-rows.ts'

const SHOWN_FINDINGS = 8

const SEVERITY_TEXT: Record<Severity, string> = {
  blocking: 'font-semibold text-danger',
  major: 'font-semibold text-warning',
  minor: 'text-foreground',
  nit: 'text-muted',
}

const specialityOf = (reviewer: string, t: TFunction) => {
  const key = Object.entries(SPECIALITY).find(([id]) => id === reviewer)?.[1]
  return key === undefined ? reviewer : t(key)
}

const progressOf = (progress: string, t: TFunction) => (progress === 'running' ? t('attempt.review.running') : progress)

export function ReviewTable({ review }: { review: Review }) {
  const { t } = useTranslation()
  const count = (reviewer: string, { severity, findings }: { severity: Severity; findings: Finding[] }) => (
    <Table.Cell className="text-center tabular-nums" key={severity}>
      {findings.length === 0 ? (
        <span className="text-muted">·</span>
      ) : (
        <Tooltip delay={150}>
          <Tooltip.Trigger
            aria-label={t('attempt.review.findings', {
              count: findings.length,
              severity,
              speciality: specialityOf(reviewer, t),
            })}
            className={`inline-block cursor-default rounded px-1.5 underline decoration-dotted underline-offset-4 ${SEVERITY_TEXT[severity]}`}
          >
            {findings.length}
          </Tooltip.Trigger>
          <Tooltip.Content className="max-w-lg">
            <FindingList findings={findings} />
          </Tooltip.Content>
        </Tooltip>
      )}
    </Table.Cell>
  )
  const totals = review.handoff && reviewTotals(review.handoff)
  const rows = reviewerRows(review)
  if (rows.every((row) => 'coverage' in row && row.coverage.status === 'skipped')) {
    return (
      <p className="rounded-xl bg-surface-secondary px-4 py-3 text-muted text-sm">{t('attempt.review.noReviewer')}</p>
    )
  }
  return (
    <Table variant="secondary">
      <Table.ScrollContainer>
        <Table.Content aria-label={t('attempt.review.table')}>
          <Table.Header>
            <Table.Column isRowHeader>{t('attempt.review.speciality')}</Table.Column>
            {Severity.options.map((severity) => (
              <Table.Column className="text-center" key={severity}>
                {severity}
              </Table.Column>
            ))}
          </Table.Header>
          <Table.Body>
            {rows.map((row) => (
              <Table.Row id={row.reviewer} key={row.reviewer}>
                <Table.Cell className="whitespace-nowrap">
                  {specialityOf(row.reviewer, t)}
                  {'coverage' in row && row.coverage.status === 'partial' && (
                    <Chip className="ms-2" color="warning" size="sm" variant="soft">
                      {t('attempt.review.files', { reviewed: row.coverage.reviewed, count: row.coverage.files })}
                    </Chip>
                  )}
                </Table.Cell>
                {'progress' in row ? (
                  <Table.Cell colSpan={Severity.options.length}>
                    <Chip color="accent" size="sm" variant="soft">
                      {progressOf(row.progress, t)}
                    </Chip>
                  </Table.Cell>
                ) : row.coverage.status === 'lost' || row.coverage.status === 'skipped' ? (
                  <Table.Cell className="text-muted text-sm italic" colSpan={Severity.options.length}>
                    {row.coverage.status === 'lost' ? t('attempt.review.lost') : t('attempt.review.skipped')}
                  </Table.Cell>
                ) : (
                  Severity.options.map((severity) =>
                    count(row.reviewer, { severity, findings: row.findings[severity] }),
                  )
                )}
              </Table.Row>
            ))}
            {totals && (
              <Table.Row className="border-separator border-t" id="total">
                <Table.Cell className="text-muted text-xs">{t('attempt.review.total')}</Table.Cell>
                {Severity.options.map((severity) => (
                  <Table.Cell className="text-center text-muted text-xs tabular-nums" key={severity}>
                    {totals[severity].length === 0 ? '·' : totals[severity].length}
                  </Table.Cell>
                ))}
              </Table.Row>
            )}
          </Table.Body>
        </Table.Content>
      </Table.ScrollContainer>
    </Table>
  )
}

function FindingList({ findings }: { findings: Finding[] }) {
  const { t } = useTranslation()
  return (
    <ul className="flex flex-col gap-1.5 text-xs">
      {findings.slice(0, SHOWN_FINDINGS).map((finding) => (
        <li className="line-clamp-2" key={`${finding.file}:${finding.line}:${finding.finding}`}>
          <span className="font-mono text-muted">
            {finding.file.split('/').at(-1)}:{finding.line}
          </span>{' '}
          {finding.finding}
        </li>
      ))}
      {findings.length > SHOWN_FINDINGS && (
        <li className="text-muted">{t('attempt.review.more', { count: findings.length - SHOWN_FINDINGS })}</li>
      )}
    </ul>
  )
}
