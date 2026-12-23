import type { Waiting } from '@bernard/contracts/record/snapshot'
import { Button, Description, Label, Radio, RadioGroup, TextArea, TextField } from '@heroui/react'
import { useState } from 'react'
import type { resumeRun } from '#viewer/src/api.ts'
import { Allowance } from '#viewer/src/components/allowance.tsx'
import { Dialog } from '#viewer/src/components/dialog.tsx'
import { type AnswersWait, answersEvent } from '#viewer/src/run/waits.ts'

const OTHER = '#autre-réponse'

function DecisionField(props: {
  decision: AnswersWait['decisions'][number]
  answer: string
  onChange: (answer: string) => void
}) {
  const { decision, answer, onChange } = props
  const choices = [decision.choice, ...(decision.options ?? [])]
  const [other, setOther] = useState(false)
  const picked = other ? OTHER : answer
  return (
    <div className="flex flex-col gap-2">
      <RadioGroup
        name={decision.id}
        onChange={(value) => {
          setOther(value === OTHER)
          onChange(value === OTHER ? '' : value)
        }}
        value={picked}
      >
        <Label>{decision.question}</Label>
        <Description>{decision.why}</Description>
        {[...choices, OTHER].map((choice) => (
          <Radio className="flex items-center gap-2" key={choice} value={choice}>
            <Radio.Control>
              <Radio.Indicator />
            </Radio.Control>
            <Radio.Content>
              <Label>{choice === OTHER ? 'Autre réponse' : choice}</Label>
            </Radio.Content>
          </Radio>
        ))}
      </RadioGroup>
      {other && (
        <TextField aria-label={`Autre réponse à ${decision.question}`} isRequired onChange={onChange} value={answer}>
          <TextArea />
        </TextField>
      )}
    </div>
  )
}

function Answers(props: {
  waiting: AnswersWait
  open: boolean
  onClose: () => void
  onSend: (event: ReturnType<typeof answersEvent>) => void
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
          <Button onPress={() => props.onSend({ type: 'decisions.confirmed' })} variant="secondary">
            Tout confirmer
          </Button>
          <Button isDisabled={!complete} onPress={() => props.onSend(answersEvent(props.waiting, answers))}>
            Envoyer les réponses
          </Button>
        </>
      }
      heading={`Décisions de ${props.waiting.step}`}
      onClose={props.onClose}
      open={props.open}
    >
      {props.waiting.decisions.map((decision) => (
        <DecisionField
          answer={answers[decision.id] ?? ''}
          decision={decision}
          key={decision.id}
          onChange={(answer) => setAnswers((given) => ({ ...given, [decision.id]: answer }))}
        />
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
        <Answers onClose={onClose} onSend={onSend} open={open === 'answer'} waiting={waiting} />
      )}
    </>
  )
}
