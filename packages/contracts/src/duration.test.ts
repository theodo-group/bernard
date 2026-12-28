import { describe, expect, it } from 'vitest'
import { Duration, durationMs } from './duration.ts'
import { PipelineSchema } from './pipeline/pipeline.ts'

describe('durations', () => {
  it.each([
    ['90s', 90_000],
    ['2m', 120_000],
    ['1h', 3_600_000],
  ])('reads %s as %i ms', (text, ms) => {
    expect(durationMs(Duration.parse(text))).toBe(ms)
  })

  it.each(['', '0s', '10', 'm', '1d', '1.5m', '-2m', ' 2m'])('refuses %j', (text) => {
    expect(Duration.safeParse(text).success).toBe(false)
  })

  it('defaults the pipeline’s commandTimeout to ten minutes, and takes another', () => {
    expect(PipelineSchema.parse({}).commandTimeout).toBe('10m')
    expect(PipelineSchema.parse({ commandTimeout: '30s' }).commandTimeout).toBe('30s')
    expect(PipelineSchema.safeParse({ commandTimeout: 'soon' }).success).toBe(false)
  })
})
