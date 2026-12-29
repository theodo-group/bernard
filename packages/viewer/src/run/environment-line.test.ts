import { describe, expect, it } from 'vitest'
import type { Language } from '#viewer/src/i18n/languages.ts'
import { runEnvironmentLine } from './environment-line.ts'

const environmentLine = (
  environment: { where: string; action: string; waited?: number; error?: string },
  language: Language,
) => runEnvironmentLine({ status: 'preparing', environment }, language)

describe('the line of a run that prepares its environment', () => {
  it('tells how long the runner has waited on the agent, with the decimal sign of the language', () => {
    expect(environmentLine({ where: '262-plan', action: 'wait', waited: 1.5 }, 'fr')).toBe(
      "262-plan : attend l'agent 1,5 min",
    )
    expect(environmentLine({ where: '262-plan', action: 'wait', waited: 1.5 }, 'en')).toBe(
      '262-plan: waiting on the agent 1.5 min',
    )
  })

  it('tells an action the runner takes on the environment', () => {
    const line = (action: string) => environmentLine({ where: '262-plan', action }, 'fr')
    expect([line('create'), line('start'), line('restart'), line('update'), line('stop')]).toEqual([
      '262-plan : création',
      '262-plan : démarrage',
      '262-plan : redémarrage',
      '262-plan : mise à jour',
      '262-plan : arrêt',
    ])
  })

  it('tells an action in English with the English catalogue', () => {
    expect(environmentLine({ where: '262-plan', action: 'restart' }, 'en')).toBe('262-plan: restarting')
  })

  it('tells zero minutes when the wait reports no duration yet', () => {
    expect(environmentLine({ where: '262-plan', action: 'wait' }, 'fr')).toBe("262-plan : attend l'agent 0,0 min")
  })

  it('tells an action it does not know as it is', () => {
    expect(environmentLine({ where: '262-plan', action: 'migrate' }, 'fr')).toBe('262-plan : migrate')
    expect(environmentLine({ where: '262-plan', action: 'migrate' }, 'en')).toBe('262-plan: migrate')
  })

  it('rounds an unrounded wait to one decimal', () => {
    expect(environmentLine({ where: '262-plan', action: 'wait', waited: 100_000 / 60_000 }, 'fr')).toBe(
      "262-plan : attend l'agent 1,7 min",
    )
  })

  it('tells a failure even while the runner waits on the agent', () => {
    expect(environmentLine({ where: '262-plan', action: 'wait', waited: 1.5, error: 'no port free' }, 'fr')).toBe(
      '262-plan : en échec',
    )
  })

  it('tells a failure, whatever the action', () => {
    expect(environmentLine({ where: '262-plan', action: 'create', error: 'no port free' }, 'fr')).toBe(
      '262-plan : en échec',
    )
    expect(environmentLine({ where: '262-plan', action: 'create', error: 'no port free' }, 'en')).toBe(
      '262-plan: failing',
    )
  })
})

describe('the environment line of a run summary', () => {
  const environment = { where: '262-plan', action: 'wait', waited: 1.5 }

  it('shows nothing for a run that is not preparing', () => {
    expect(runEnvironmentLine({ status: 'running', environment }, 'en')).toBeUndefined()
  })

  it('shows nothing for a preparing run that has not reported its environment yet', () => {
    expect(runEnvironmentLine({ status: 'preparing' }, 'en')).toBeUndefined()
  })
})
