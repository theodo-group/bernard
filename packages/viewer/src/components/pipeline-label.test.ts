import { describe, expect, it } from 'vitest'
import { pipelineLabel } from './pipeline-label.ts'

describe('the pipeline a run shows', () => {
  it('shows the name of the pipeline the run ran', () => {
    expect(pipelineLabel('migrate')).toBe('migrate')
  })

  it('shows a dash until the trace names a pipeline', () => {
    expect(pipelineLabel(undefined)).toBe('–')
  })
})
