import type { FactoryConfig } from '@bernard/contracts/config'
import type { ArchiveGuard, RunWriter } from '@bernard/telemetry/telemetry'
import type { TraceEntry } from '@bernard/telemetry/trace'
import { messageOf } from '#cli/errors.ts'
import { traceWriter } from './trace.ts'

/** The run's trace, and whether it holds the run's end yet. */
export function endingTrace(
  telemetry: RunWriter,
  say: (line: string) => void,
): { trace: (event: TraceEntry) => void; ended: () => boolean } {
  const traced = traceWriter(telemetry, say)
  let ended = false
  return {
    trace: (event) => {
      ended ||= event.type === 'run.end'
      traced(event)
    },
    ended: () => ended,
  }
}

/** How long a run waits for its archive before it goes on to its release and its exit: a hung push must not hold it. */
const ARCHIVE_CEILING_MS = 120_000

/**
 * Archives the run once, after its end: whoever ends the run asks, and the first ask archives. A run that wrote no end
 * archives nothing, and an archive that fails is a warning, never an error: the run's exit code stays its own.
 */
export function archiver(
  telemetry: RunWriter,
  {
    guard,
    ended,
    config,
    warn,
  }: {
    guard: ArchiveGuard
    ended: () => boolean
    config: FactoryConfig['adapters']['telemetry']
    warn: (line: string) => void
  },
): () => Promise<boolean> {
  const where = config.type === 'branch' ? config.branch : 'its branch'
  let archiving: Promise<boolean> | undefined
  const archive = async () => {
    let timer: NodeJS.Timeout | undefined
    const ceiling = new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new Error(`no answer within ${ARCHIVE_CEILING_MS / 1000} s`)), ARCHIVE_CEILING_MS)
      timer.unref()
    })
    try {
      return await Promise.race([telemetry.archive(guard), ceiling])
    } catch (error) {
      warn(`the run's trace is not archived on ${where}: ${messageOf(error)}`)
      return false
    } finally {
      clearTimeout(timer)
    }
  }
  return () => {
    if (!ended()) {
      return Promise.resolve(false)
    }
    archiving ??= archive()
    return archiving
  }
}

/** How long the run waits for its last spans to reach the backend before it goes on (IDR telemetry-and-viewer). */
const FLUSH_CEILING_MS = 5_000

export async function closeTelemetry(telemetry: RunWriter, say: (line: string) => void): Promise<void> {
  const ceiling = new Promise<void>((resolve) => {
    setTimeout(resolve, FLUSH_CEILING_MS).unref()
  })
  await Promise.race([telemetry.close().catch((error: unknown) => say(String(error))), ceiling])
}
