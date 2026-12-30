import { shownProse, spelledOut } from '@bernard/orchestrator/shown-text'
import type { RunnerEvent, WorkEvent } from '#cli/runners/runner.ts'

type StepEvent = Extract<RunnerEvent, { request: unknown }>
type StepEnd = Extract<RunnerEvent, { type: 'step.end' }>

/** The progress line of a runner event, with the step's handoff under it when `handoffs` asks for it. */
export function progressLine(event: Exclude<RunnerEvent, WorkEvent>, handoffs: boolean): string {
  if (event.type === 'warning') {
    return `warning: ${shownProse(event.message)}`
  }
  if (event.type === 'environment') {
    return environmentLine(event)
  }
  if (event.type === 'step.start') {
    return startLine(event)
  }
  const line = endLine(event)
  if (!handoffs || event.handoff === undefined) {
    return line
  }
  const handoff = JSON.stringify(event.handoff, null, 2)
    .split('\n')
    .map((json) => `    ${spelledOut(json)}`)
  return [line, ...handoff].join('\n')
}

function environmentLine(event: Extract<RunnerEvent, { type: 'environment' }>): string {
  switch (event.action) {
    case 'wait':
      return `${event.where}: waiting for the agent (${(event.waited ?? 0).toFixed(1)} min)`
    case 'queue':
      return `${event.where} is queued for a workspace slot: place ${event.place} of ${event.of}`
    case 'unqueue':
      return event.error === undefined
        ? `${event.where} took a workspace slot`
        : `${event.where} left the queue for a workspace slot: ${shownProse(event.error)}`
    case 'create':
    case 'start':
    case 'restart':
    case 'update':
    case 'stop':
      return event.error
        ? `${event.where}: ${event.action} failed, ${shownProse(event.error)}`
        : `${event.where}: ${event.action}`
  }
}

function startLine(event: Extract<RunnerEvent, { type: 'step.start' }>): string {
  const modelText = event.model !== undefined ? `, model ${event.model}` : ''
  const sentBy = event.request.failures?.length
    ? `, sent by ${event.request.failures.map(({ step, class: failureClass }) => `${shownProse(step.id)} (${shownProse(failureClass ?? 'failed')})`).join(', ')}`
    : ''
  const started = event.rejoined
    ? `${event.request.step} rejoined #${event.request.attempt}`
    : `${event.request.step} #${event.request.attempt} started`
  return `${whoOf(event)}: ${started} in ${event.where}${sentBy}, supervisor ${event.supervisor}${modelText}, attempt ${event.attemptId}`
}

function whoOf(event: StepEvent): string {
  return event.request.ticket ? `ticket ${event.request.ticket}` : `feature`
}

function usageOf(event: StepEnd): string {
  return event.usage?.costUsd !== undefined
    ? `, $${event.usage.costUsd.toFixed(2)}`
    : event.usage?.aiCredits !== undefined
      ? `, ${event.usage.aiCredits.toFixed(2)} AI credits`
      : ''
}

function endLine(event: StepEnd): string {
  const step = `${event.request.step} #${event.request.attempt}`
  const exitText = event.exitCode !== undefined ? `, exit ${event.exitCode}` : ''
  const modelText = event.model !== undefined ? `, model ${event.model}` : ''
  const usageText = usageOf(event)
  if (event.error) {
    return `${whoOf(event)}: ${step} crashed${exitText}${modelText}${usageText}: ${shownProse(event.error)}`
  }
  const outcome = event.outcome
  const detail = outcome?.failureClass
    ? ` (${shownProse(outcome.failureClass)}: ${shownProse(outcome.error ?? '')})`
    : ''
  const tickets = outcome?.tickets ? `, tickets ${outcome.tickets.map((t) => t.id).join(' ')}` : ''
  const decisions = outcome?.decisions.length ? `, ${outcome.decisions.length} decision(s)` : ''
  return `${whoOf(event)}: ${step} ${outcome?.result}${detail}${tickets}${decisions}${exitText}${modelText}${usageText}`
}
