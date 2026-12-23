import { Button } from '@heroui/react'
import { Dialog } from '#viewer/src/components/dialog.tsx'
import type { WaitAction } from '#viewer/src/run/waits.ts'

export function AllowButton(props: { actions: WaitAction[]; disabled: boolean; onOpen: () => void }) {
  if (!props.actions.includes('allow')) {
    return null
  }
  return (
    <Button isDisabled={props.disabled} onPress={props.onOpen} size="sm" variant="secondary">
      Autoriser et relancer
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
  return (
    <Dialog
      footer={
        <>
          <Button onPress={props.onClose} variant="secondary">
            Annuler
          </Button>
          <Button onPress={() => props.onSend({ type: 'allow', paths: props.paths })}>Autoriser et relancer</Button>
        </>
      }
      heading={`Autoriser ${props.step} à écrire hors de son scope`}
      onClose={props.onClose}
      open={props.open}
    >
      <p>Ces fichiers sont remis dans la copie de travail du ticket, puis l’étape repart avec ce droit :</p>
      <ul className="font-mono text-xs">
        {props.paths.map((path) => (
          <li key={path}>{path}</li>
        ))}
      </ul>
    </Dialog>
  )
}
