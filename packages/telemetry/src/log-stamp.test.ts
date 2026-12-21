import { describe, expect, it } from 'vitest'
import { splitStamp, stampLine } from './log-stamp.ts'

describe('the stamp of an attempt log line', () => {
  it('prefixes a line with the ISO time it is written at', () => {
    expect(stampLine('→ Bash ls', new Date('2026-11-27T10:00:00.123Z'))).toBe('2026-11-27T10:00:00.123Z → Bash ls')
  })

  it('splits a stamped line into its time and the line', () => {
    expect(splitStamp('2026-11-27T10:00:00.123Z │ → Bash#ab12 ls')).toEqual({
      at: '2026-11-27T10:00:00.123Z',
      line: '│ → Bash#ab12 ls',
    })
  })

  it('returns an unstamped line whole, with no time', () => {
    expect(splitStamp('→ Bash ls')).toEqual({ line: '→ Bash ls' })
    expect(splitStamp('2026-11-27 10:00:00 → Bash ls')).toEqual({ line: '2026-11-27 10:00:00 → Bash ls' })
  })
})
