import type { RunnerEvent, WorkEvent } from '#cli/runners/runner.ts'

type StepEnd = Extract<RunnerEvent, { type: 'step.end' }>

/** The progress line of a runner event, with the step's handoff under it when `handoffs` asks for it. */
export function progressLine(event: Exclude<RunnerEvent, WorkEvent>, handoffs: boolean): string {
  if (event.type === 'environment' && event.action === 'wait') {
    return `${event.where}: waiting for the agent (${(event.waited ?? 0).toFixed(1)} min)`
  }
  if (event.type === 'warning') {
    return `warning: ${event.message}`
  }
  if (event.type === 'environment') {
    return event.error ? `${event.where}: ${event.action} failed, ${event.error}` : `${event.where}: ${event.action}`
  }
  if (event.type === 'step.start') {
    return startLine(event)
  }
  const line = endLine(event)
  if (!handoffs || event.handoff === undefined) {
    return line
  }
  return `${line}\n${JSON.stringify(event.handoff, null, 2).replace(/^/gm, '    ')}`
}

function startLine(event: Extract<RunnerEvent, { type: 'step.start' }>): string {
  const { ref } = event.request
  const modelText = event.model !== undefined ? `, model ${event.model}` : ''
  const sentBy = event.request.failures?.length
    ? `, sent by ${event.request.failures.map(({ step, class: failureClass }) => `${step.id} (${failureClass ?? 'failed'})`).join(', ')}`
    : ''
  const started = event.rejoined ? `${ref.step} rejoined #${ref.attempt}` : `${ref.label} started`
  return `${ref.actorId.label}: ${started} in ${event.where}${sentBy}, supervisor ${event.supervisor}${modelText}, attempt ${event.attemptId}`
}

function usageOf(event: StepEnd): string {
  return event.usage?.costUsd !== undefined
    ? `, $${event.usage.costUsd.toFixed(2)}`
    : event.usage?.aiCredits !== undefined
      ? `, ${event.usage.aiCredits.toFixed(2)} AI credits`
      : ''
}

function endLine(event: StepEnd): string {
  const { actorId, label: step } = event.request.ref
  const exitText = event.exitCode !== undefined ? `, exit ${event.exitCode}` : ''
  const modelText = event.model !== undefined ? `, model ${event.model}` : ''
  const usageText = usageOf(event)
  if (event.error) {
    return `${actorId.label}: ${step} crashed${exitText}${modelText}${usageText}: ${event.error}`
  }
  const outcome = event.outcome
  const detail = outcome?.failureClass ? ` (${outcome.failureClass}: ${outcome.error ?? ''})` : ''
  const tickets = outcome?.tickets ? `, tickets ${outcome.tickets.map((t) => t.id).join(' ')}` : ''
  const decisions = outcome?.decisions.length ? `, ${outcome.decisions.length} decision(s)` : ''
  return `${actorId.label}: ${step} ${outcome?.result}${detail}${tickets}${decisions}${exitText}${modelText}${usageText}`
}
