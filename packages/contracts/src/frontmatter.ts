import { z } from 'zod'
import { ModelTier } from './step/step.ts'

const Name = z
  .string()
  .max(64)
  .regex(/^[a-z0-9]+(-[a-z0-9]+)*$/, 'lowercase letters, digits and single hyphens only')

export const SkillFrontmatterSchema = z.strictObject({
  name: Name,
  description: z.string().min(1).max(1024),
  'disable-model-invocation': z.boolean().optional(),
  'argument-hint': z.string().min(1).optional(),
})
export type SkillFrontmatter = z.infer<typeof SkillFrontmatterSchema>

export const NeutralTool = z.enum(['read', 'write', 'edit', 'bash', 'grep', 'find', 'ls'])
export type NeutralTool = z.infer<typeof NeutralTool>

export const AgentFrontmatterSchema = z.strictObject({
  name: Name,
  description: z.string().min(1).max(512),
  tools: z.array(NeutralTool).min(1).optional(),
  model: ModelTier.optional(),
})
export type AgentFrontmatter = z.infer<typeof AgentFrontmatterSchema>
