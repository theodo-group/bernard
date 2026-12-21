import type { FactoryConfig } from '@bernard/contracts/config'

/** Writes the archived runs that the project's runs folder lacks, or holds without their end. Rejects when the archive cannot be read. */
export type RestoreRuns = () => Promise<void>

interface RunArchive {
  restore: RestoreRuns
  from: string
}

export type FindRunArchive = (
  telemetry: FactoryConfig['adapters']['telemetry'],
  where: { root: string; scratch: string; into: string },
) => RunArchive | undefined

const ARCHIVE_EVERY_MS = 30_000

export function followArchive(
  restore: RestoreRuns,
  {
    warn,
    say,
    every = ARCHIVE_EVERY_MS,
  }: { warn: (line: string) => void; say: (line: string) => void; every?: number },
): () => void {
  let stopped = false
  let failure: string | undefined
  let timer: NodeJS.Timeout | undefined
  const once = async () => {
    try {
      await restore()
      if (failure !== undefined) {
        say('the archived runs are restored again')
        failure = undefined
      }
    } catch (error) {
      const message = `the archived runs are not restored: ${error instanceof Error ? error.message : String(error)}`
      if (message !== failure) {
        warn(message)
      }
      failure = message
    }
  }
  const next = () => {
    if (!stopped) {
      timer = setTimeout(() => void once().then(next), every).unref()
    }
  }
  void once().then(next)
  return () => {
    stopped = true
    clearTimeout(timer)
  }
}
