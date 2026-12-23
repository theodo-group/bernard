import { PipelineSchema } from '@bernard/contracts/pipeline/pipeline'
import { createFeatureMachine } from '@bernard/orchestrator/feature/feature'
import { toMermaid } from '@bernard/orchestrator/graph/mermaid'
import { describe, expect, it } from 'vitest'
import { MERMAID_DIAGRAM } from '#viewer/mermaid-diagram.ts'

describe('MERMAID_DIAGRAM', () => {
  it('is the kind of diagram the orchestrator draws', () => {
    expect(toMermaid(createFeatureMachine(PipelineSchema.parse({}))).split('\n')[0]).toBe(MERMAID_DIAGRAM)
  })
})
