import { ModelTier } from '@bernard/contracts/config'
import { describe, expect, it } from 'vitest'
import { claudeCodeEfforts, claudeCodeModels } from './models.ts'

describe('the Claude Code models', () => {
  it('maps every model tier, so a step never misses one on Claude Code', () => {
    const models = claudeCodeModels({ models: {} })
    expect(ModelTier.options.filter((tier) => !models[tier])).toEqual([])
  })

  it('lets the config remap a tier', () => {
    expect(claudeCodeModels({ models: { claudeCode: { deep: 'opus-x' } } })).toMatchObject({
      deep: 'opus-x',
      fast: 'haiku',
    })
  })

  it('keeps the effort key out of the models', () => {
    const models = claudeCodeModels({ models: { claudeCode: { effort: { deep: 'max' } } } })
    expect(Object.keys(models).sort()).toEqual(['balanced', 'deep', 'fast'])
  })

  it('reads the effort of each tier, none by default', () => {
    expect(claudeCodeEfforts({ models: { claudeCode: { effort: { deep: 'max' } } } })).toEqual({ deep: 'max' })
    expect(claudeCodeEfforts({ models: {} })).toEqual({})
  })
})
