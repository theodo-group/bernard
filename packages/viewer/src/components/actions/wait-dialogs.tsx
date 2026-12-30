import type { Waiting } from '@bernard/contracts/record/snapshot'
import { Button, Description, Label, Radio, RadioGroup, TextArea, TextField } from '@heroui/react'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { resumeRun } from '#viewer/src/api.ts'
import { Dialog } from '#viewer/src/components/dialog.tsx'
import { type AnswersWait, answersEvent } from '#viewer/src/run/waits.ts'
import { Allowance } from './allowance.tsx'

const OTHER = '#other-answer'

function DecisionField(props: {
  decision: AnswersWait['decisions'][number]
  answer: string
  onChange: (answer: string) => void
}) {
  const { decision, answer, onChange } = props
  const choices = [decision.choice, ...(decision.options ?? [])]
  const [other, setOther] = useState(false)
  const { t } = useTranslation()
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
              <Label>{choice === OTHER ? t('actions.answers.other') : choice}</Label>
            </Radio.Content>
          </Radio>
        ))}
      </RadioGroup>
      {other && (
        <TextField
          aria-label={t('actions.answers.otherOf', { question: decision.question })}
          isRequired
          onChange={onChange}
          value={answer}
        >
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
  const { t } = useTranslation()
  const complete = props.waiting.decisions.every(({ id }) => (answers[id] ?? '').trim() !== '')
  return (
    <Dialog
      footer={
        <>
          <Button onPress={props.onClose} variant="secondary">
            {t('actions.cancel')}
          </Button>
          <Button onPress={() => props.onSend({ type: 'decisions.confirmed' })} variant="secondary">
            {t('actions.answers.confirmAll')}
          </Button>
          <Button isDisabled={!complete} onPress={() => props.onSend(answersEvent(props.waiting, answers))}>
            {t('actions.answers.send')}
          </Button>
        </>
      }
      heading={t('actions.answers.heading', { step: props.waiting.step })}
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
  const { t } = useTranslation()
  return (
    <Dialog
      footer={
        <>
          <Button onPress={props.onClose} variant="secondary">
            {t('actions.cancel')}
          </Button>
          <Button isDisabled={feedback.trim() === ''} onPress={() => props.onSend(feedback)}>
            {t('actions.changes.send')}
          </Button>
        </>
      }
      heading={t('actions.changes.heading', { step: props.step })}
      onClose={props.onClose}
      open={props.open}
    >
      <TextField isRequired onChange={setFeedback} value={feedback}>
        <Label>{t('actions.changes.feedback')}</Label>
        <Description>{t('actions.changes.description')}</Description>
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
