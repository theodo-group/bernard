import { ComboBox, Description, Input, Label, ListBox } from '@heroui/react'
import { useQuery } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { TRACKER_ISSUES_STALE_MS, trackerIssuesQuery } from '#viewer/src/api.ts'

const searchable = (text: string) => text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()

export function TrackerIssuesField({
  feature,
  placeholder,
  isDisabled,
  isRequired,
  onChange,
}: {
  feature: string
  placeholder: string
  isDisabled: boolean
  isRequired: boolean
  onChange: (feature: string) => void
}) {
  const { t } = useTranslation()
  const { data, isError, isFetching, dataUpdatedAt, errorUpdatedAt, refetch } = useQuery(trackerIssuesQuery)
  const issues = data?.issues ?? []
  const byKey = new Map(issues.map((issue) => [issue.key, issue]))
  const matches = (key: string, typed: string) => {
    const issue = byKey.get(key)
    return (
      issue !== undefined &&
      searchable([issue.key, issue.title, issue.status ?? ''].join(' ')).includes(searchable(typed))
    )
  }
  const refreshed = () => {
    if (!isFetching && Date.now() - Math.max(dataUpdatedAt, errorUpdatedAt) > TRACKER_ISSUES_STALE_MS) {
      void refetch({ cancelRefetch: false })
    }
  }
  const note = isError
    ? t('newRun.trackerIssues.unavailable')
    : data?.partial === true
      ? t('newRun.trackerIssues.partial')
      : undefined

  return (
    <ComboBox
      allowsCustomValue
      className="w-72 max-w-full"
      defaultFilter={matches}
      inputValue={feature}
      isDisabled={isDisabled}
      isRequired={isRequired}
      onInputChange={onChange}
      onOpenChange={(open) => open && refreshed()}
      onSelectionChange={(key) => key !== null && onChange(String(key))}
    >
      <Label>{t('newRun.feature')}</Label>
      <ComboBox.InputGroup>
        <Input onFocus={refreshed} placeholder={placeholder} />
        <ComboBox.Trigger />
      </ComboBox.InputGroup>
      {note !== undefined && <Description>{note}</Description>}
      <ComboBox.Popover>
        <ListBox items={issues}>
          {(issue) => (
            <ListBox.Item id={issue.key} textValue={issue.key}>
              <div className="flex min-w-0 flex-col">
                <span className="flex min-w-0 gap-2">
                  <span className="font-mono">{issue.key}</span>
                  <span className="truncate">{issue.title}</span>
                </span>
                {issue.status !== undefined && <span className="text-muted text-xs">{issue.status}</span>}
              </div>
            </ListBox.Item>
          )}
        </ListBox>
      </ComboBox.Popover>
    </ComboBox>
  )
}
