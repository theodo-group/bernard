import type { RunWriter } from '@bernard/telemetry/telemetry'
import { spoken } from '#cli/time.ts'

/** How long the run waits for its last spans to reach the backend before it goes on (IDR telemetry-and-viewer). */
const FLUSH_CEILING_MS = 5_000

export async function flushed(telemetry: Pick<RunWriter, 'close'>, say: (line: string) => void): Promise<void> {
  const ceiling = Promise.withResolvers<void>()
  const timer = setTimeout(() => {
    say(`the run's last spans did not reach the backend within ${spoken(FLUSH_CEILING_MS)}: some may be missing there`)
    ceiling.resolve()
  }, FLUSH_CEILING_MS).unref()
  await Promise.race([telemetry.close().catch((error: unknown) => say(String(error))), ceiling.promise])
  clearTimeout(timer)
}
