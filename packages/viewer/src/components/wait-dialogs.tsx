import type { Waiting } from '@bernard/contracts/snapshot'
import { Button, Description, Label, TextArea, TextField } from '@heroui/react'
import { useState } from 'react'
import type { resumeRun } from '../api.ts'
import { Allowance } from './allowance.tsx'
import { Dialog } from './dialog.tsx'

function Answers(props: {
  waiting: Extract<Waiting, { on: 'answers' }>
  open: boolean
  onClose: () => void
  onSend: (answers: Record<string, string>) => void
}) {
  const [answers, setAnswers] = useState<Record<string, string>>(() =>
    Object.fromEntries(props.waiting.decisions.map(({ id, choice }) => [id, choice])),
  )
  const complete = props.waiting.decisions.every(({ id }) => (answers[id] ?? '').trim() !== '')
  return (
    <Dialog
      footer={
        <>
          <Button onPress={props.onClose} variant="secondary">
            Annuler
          </Button>
          <Button isDisabled={!complete} onPress={() => props.onSend(answers)}>
            Envoyer les réponses
          </Button>
        </>
      }
      heading={`Décisions de ${props.waiting.step}`}
      onClose={props.onClose}
      open={props.open}
    >
      {props.waiting.decisions.map(({ id, question, why, options }) => (
        <TextField
          isRequired
          key={id}
          onChange={(text) => setAnswers((given) => ({ ...given, [id]: text }))}
          value={answers[id] ?? ''}
        >
          <Label>{question}</Label>
          <Description>{why}</Description>
          <TextArea placeholder={options?.join(', ')} />
        </TextField>
      ))}
    </Dialog>
  )
}

function ChangesRequest(props: {
  step: string
  open: boolean
  onClose: () => void
  onSend: (feedback: string) => void
}) {
  const [feedback, setFeedback] = useState('')
  return (
    <Dialog
      footer={
        <>
          <Button onPress={props.onClose} variant="secondary">
            Annuler
          </Button>
          <Button isDisabled={feedback.trim() === ''} onPress={() => props.onSend(feedback)}>
            Renvoyer avec ce retour
          </Button>
        </>
      }
      heading={`Demander des changements sur ${props.step}`}
      onClose={props.onClose}
      open={props.open}
    >
      <TextField isRequired onChange={setFeedback} value={feedback}>
        <Label>Retour</Label>
        <Description>L’étape le reçoit à sa prochaine tentative.</Description>
        <TextArea rows={5} />
      </TextField>
    </Dialog>
  )
}

export function WaitDialogs(props: {
  waiting: Waiting
  open: 'request-changes' | 'answer' | 'allow' | undefined
  onClose: () => void
  onSend: (event: Parameters<typeof resumeRun>[0]['event']) => unknown
}) {
  const { waiting, open, onClose, onSend } = props
  return (
    <>
      {waiting.on === 'human' && (
        <ChangesRequest
          onClose={onClose}
          onSend={(feedback) => onSend({ type: 'gate.changesRequested', feedback })}
          open={open === 'request-changes'}
          step={waiting.step}
        />
      )}
      {waiting.on === 'retry' && waiting.restored !== undefined && (
        <Allowance
          onClose={onClose}
          onSend={onSend}
          open={open === 'allow'}
          paths={waiting.restored}
          step={waiting.step}
        />
      )}
      {waiting.on === 'answers' && (
        <Answers
          onClose={onClose}
          onSend={(answers) => onSend({ type: 'decisions.answered', answers })}
          open={open === 'answer'}
          waiting={waiting}
        />
      )}
    </>
  )
}
