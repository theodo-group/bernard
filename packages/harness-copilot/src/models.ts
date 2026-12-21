import type { FactoryConfig, ModelTier } from '@bernard/contracts/config'

export function copilotModels(config: Pick<FactoryConfig, 'models'>): Partial<Record<ModelTier, string>> {
  return config.models.copilot ?? {}
}
