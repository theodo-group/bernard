import type { AwakeClock } from './awake-clock.ts'
import type { Followed } from './supervised-attempt.ts'

export type StepStatus = 'running' | 'ended' | 'missing'

export const CHUNK = 1024 * 1024

export function receive(
  chunk: Buffer,
  {
    progress,
    clock,
    onChunk,
  }: { progress: { offset: number; grew: number }; clock: AwakeClock; onChunk: (chunk: Buffer) => void },
): void {
  if (chunk.length > 0) {
    progress.offset += chunk.length
    progress.grew = clock.now()
    onChunk(chunk)
  }
}

export interface Polled {
  found: StepStatus
  exit: string
  stderr: string
  chunk: Buffer
}

export function endOf({ found, exit, stderr, chunk }: Polled): Followed | undefined {
  if (found === 'running' || chunk.length >= CHUNK) {
    return undefined
  }
  return {
    end: 'ended',
    exit: /^\d+$/.test(exit.trim()) ? Number(exit.trim()) : undefined,
    stderr: Buffer.from(stderr.trim(), 'base64').toString('utf8'),
  }
}

export function parseStatus(line: string): StepStatus | undefined {
  return line === 'running' || line === 'ended' || line === 'missing' ? line : undefined
}
