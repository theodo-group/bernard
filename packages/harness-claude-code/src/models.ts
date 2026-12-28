import type { FactoryConfig, ModelTier } from '@bernard/contracts/config'
import type { Effort } from '@bernard/contracts/step/step'

const DEFAULT_MODELS: Record<ModelTier, string> = { fast: 'haiku', balanced: 'sonnet', deep: 'opus' }

export function claudeCodeModels(config: Pick<FactoryConfig, 'models'>): Record<ModelTier, string> {
  const { fast, balanced, deep } = config.models.claudeCode ?? {}
  return {
    fast: fast ?? DEFAULT_MODELS.fast,
    balanced: balanced ?? DEFAULT_MODELS.balanced,
    deep: deep ?? DEFAULT_MODELS.deep,
  }
}

export const claudeCodeEfforts = (config: Pick<FactoryConfig, 'models'>): Partial<Record<ModelTier, Effort>> =>
  config.models.claudeCode?.effort ?? {}
