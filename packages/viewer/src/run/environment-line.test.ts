import { describe, expect, it } from 'vitest'
import { runEnvironmentLine } from './environment-line.ts'

const environmentLine = (environment: { where: string; action: string; waited?: number; error?: string }) =>
  runEnvironmentLine({ status: 'preparing', environment })

describe('the line of a run that prepares its environment', () => {
  it('tells how long the runner has waited on the agent, with a decimal comma', () => {
    expect(environmentLine({ where: '262-plan', action: 'wait', waited: 1.5 })).toBe(
      "262-plan : attend l'agent 1,5 min",
    )
  })

  it('tells an action the runner takes on the environment', () => {
    const line = (action: string) => environmentLine({ where: '262-plan', action })
    expect([line('create'), line('start'), line('restart'), line('stop')]).toEqual([
      '262-plan : création',
      '262-plan : démarrage',
      '262-plan : redémarrage',
      '262-plan : arrêt',
    ])
  })

  it('tells zero minutes when the wait reports no duration yet', () => {
    expect(environmentLine({ where: '262-plan', action: 'wait' })).toBe("262-plan : attend l'agent 0,0 min")
  })

  it('tells an action it does not know as it is', () => {
    expect(environmentLine({ where: '262-plan', action: 'migrate' })).toBe('262-plan : migrate')
  })

  it('rounds an unrounded wait to one decimal', () => {
    expect(environmentLine({ where: '262-plan', action: 'wait', waited: 100_000 / 60_000 })).toBe(
      "262-plan : attend l'agent 1,7 min",
    )
  })

  it('tells a failure even while the runner waits on the agent', () => {
    expect(environmentLine({ where: '262-plan', action: 'wait', waited: 1.5, error: 'no port free' })).toBe(
      '262-plan : en échec',
    )
  })

  it('tells a failure, whatever the action', () => {
    expect(environmentLine({ where: '262-plan', action: 'create', error: 'no port free' })).toBe('262-plan : en échec')
  })
})

describe('the environment line of a run summary', () => {
  const environment = { where: '262-plan', action: 'wait', waited: 1.5 }

  it('shows nothing for a run that is not preparing', () => {
    expect(runEnvironmentLine({ status: 'running', environment })).toBeUndefined()
  })

  it('shows nothing for a preparing run that has not reported its environment yet', () => {
    expect(runEnvironmentLine({ status: 'preparing' })).toBeUndefined()
  })
})
