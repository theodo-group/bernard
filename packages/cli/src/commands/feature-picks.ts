import type { FeatureName, OpenQuestionId } from '@bernard/contracts/ids'
import type { CommandLineEvent } from '#cli/command-line-event.ts'
import { enter, pick } from '#cli/pick.ts'
import type { CreateRecordReads } from '#cli/records/port.ts'
import { RecordError } from '#cli/records.ts'
import {
  drivenFeatures,
  type FeatureStatus,
  featureLines,
  featureStatuses,
  isWaiting,
  pastLines,
  unreadableLines,
} from '#cli/status.ts'
import { waitChoices } from '#cli/waits.ts'
import { usage } from './usage.ts'

export async function pickStatus(
  message: string,
  { statuses, lines }: { statuses: FeatureStatus[]; lines: string[] },
): Promise<FeatureStatus | undefined> {
  const index = await pick(
    message,
    statuses.map(({ view }, at) => ({ value: at, label: lines[at] ?? view.feature })),
  )
  return statuses[index]
}

export async function pickResumable(cwd: string, createRecordReads: CreateRecordReads): Promise<FeatureStatus> {
  const {
    statuses: recorded,
    past,
    unreadable,
  } = await featureStatuses({
    cwd,
    limit: 20,
    createRecordReads,
    env: process.env,
  })
  const statuses = recorded.toSorted((a, b) => Number(isWaiting(b.view)) - Number(isWaiting(a.view)))
  if (statuses.length === 0 && past.length + unreadable.length > 0) {
    throw new RecordError(
      `no feature reads to resume:\n${[...unreadableLines(unreadable), ...pastLines(past)].join('\n')}`,
    )
  }
  if (statuses.length === 0) {
    throw new RecordError('no feature has a record yet: `bernard run <slug>` starts one')
  }
  const lines = featureLines(statuses)
  return (await pickStatus('Feature to resume', { statuses, lines })) ?? usage('no feature picked')
}

export async function pickAnswer(status: FeatureStatus | undefined): Promise<CommandLineEvent | undefined> {
  const choices = status === undefined ? [] : waitChoices(status.view)
  if (choices.length === 0) {
    return undefined
  }
  const index = await pick('Answer', [
    ...choices.map((choice, at) => ({ value: at, label: choice.label })),
    { value: -1, label: 'carry the run on, answering nothing' },
  ])
  const choice = choices[index]
  if (choice === undefined) {
    return undefined
  }
  const to = choice.ticket === undefined ? {} : { ticket: choice.ticket }
  const { answer } = choice
  if (answer.type === 'gate.changesRequested') {
    return { ...to, event: { type: answer.type, feedback: await enter('Feedback') } }
  }
  if (answer.type === 'allow') {
    return { ...to, event: answer }
  }
  if (answer.type === 'questions.answered') {
    const answers = new Map<OpenQuestionId, string>()
    for (const { id, question, options } of answer.questions) {
      answers.set(
        id,
        await enter(`${id}: ${question}`, options === undefined ? {} : { placeholder: options.join(', ') }),
      )
    }
    return { ...to, event: { type: answer.type, answers } }
  }
  return { ...to, event: { type: answer.type } }
}

export async function pickDriven(cwd: string): Promise<FeatureName> {
  const driven = await drivenFeatures(cwd)
  if (driven.length === 0) {
    throw new RecordError('no run session drives a feature: `bernard run <slug>` starts one')
  }
  return pick(
    'Feature to attach to',
    driven.map(({ feature, driver }) => ({ value: feature, label: feature, hint: `process ${driver.pid}` })),
  )
}
