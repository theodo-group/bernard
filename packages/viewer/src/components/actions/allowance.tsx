import { Button } from '@heroui/react'
import { useTranslation } from 'react-i18next'
import { Dialog } from '#viewer/src/components/dialog.tsx'
import type { WaitAction } from '#viewer/src/run/waits.ts'

export function AllowButton(props: { actions: WaitAction[]; disabled: boolean; onOpen: () => void }) {
  const { t } = useTranslation()
  if (!props.actions.includes('allow')) {
    return null
  }
  return (
    <Button isDisabled={props.disabled} onPress={props.onOpen} size="sm" variant="secondary">
      {t('actions.allow.button')}
    </Button>
  )
}

export function Allowance(props: {
  step: string
  paths: string[]
  open: boolean
  onClose: () => void
  onSend: (event: { type: 'allow'; paths: string[] }) => void
}) {
  const { t } = useTranslation()
  return (
    <Dialog
      footer={
        <>
          <Button onPress={props.onClose} variant="secondary">
            {t('actions.cancel')}
          </Button>
          <Button onPress={() => props.onSend({ type: 'allow', paths: props.paths })}>
            {t('actions.allow.button')}
          </Button>
        </>
      }
      heading={t('actions.allow.heading', { step: props.step })}
      onClose={props.onClose}
      open={props.open}
    >
      <p>{t('actions.allow.body')}</p>
      <ul className="font-mono text-xs">
        {props.paths.map((path) => (
          <li key={path}>{path}</li>
        ))}
      </ul>
    </Dialog>
  )
}
