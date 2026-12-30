import { Alert } from '@heroui/react'
import { useTranslation } from 'react-i18next'
import type { Attempt } from '#viewer/src/run/derive.ts'

export function ReasonAlert({ attempt, reason }: { attempt: Attempt; reason: string }) {
  const { t } = useTranslation()
  return (
    <Alert status={attempt.status === 'failed' || attempt.status === 'crashed' ? 'danger' : 'default'}>
      <Alert.Indicator />
      <Alert.Content>
        <Alert.Title>
          {attempt.failures?.length && !attempt.outcome?.error ? t('attempt.drawer.why') : t('attempt.drawer.result')}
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
