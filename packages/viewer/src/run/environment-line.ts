import type { RunSummary } from '@bernard/telemetry/runs/summary'

const ACTION: Record<string, string> = {
  create: 'création',
  start: 'démarrage',
  restart: 'redémarrage',
  update: 'mise à jour',
  stop: 'arrêt',
}

function environmentLine(environment: NonNullable<RunSummary['environment']>): string {
  const { where, action, waited, error } = environment
  if (error !== undefined) {
    return `${where} : en échec`
  }
  if (action === 'wait') {
    return `${where} : attend l'agent ${(waited ?? 0).toFixed(1).replace('.', ',')} min`
  }
  return `${where} : ${ACTION[action] ?? action}`
}

export function runEnvironmentLine(run: Pick<RunSummary, 'status' | 'environment'>): string | undefined {
  return run.status === 'preparing' && run.environment ? environmentLine(run.environment) : undefined
}
