/** How long a signal waits for the attached steps to stop before the run goes on to its end. */
const STOP_CEILING_MS = 10_000

/** How long a signal waits for the run's archive before the run exits: a hung push must not block the exit. */
const ARCHIVE_CEILING_MS = 30_000

/** How long a signal waits for the run's working copies to be stopped before the run exits. */
const PARK_CEILING_MS = 30_000

const within = (ms: number, work: Promise<unknown>) =>
  Promise.race([
    work,
    new Promise<void>((resolve) => {
      setTimeout(resolve, ms).unref()
    }),
  ])

export function trapSignals({
  interrupt,
  archive,
  park,
  close,
  stop,
}: {
  interrupt: () => void
  archive: () => Promise<boolean | undefined>
  park: (archived: boolean) => Promise<void>
  close: () => Promise<void>
  stop: () => Promise<void> | undefined
}): () => void {
  let signaled = false
  // Warning: a signal sent to the run alone, as `kill <pid>` sends one to a detached run, reaches no attached step.
  const onSignal = (code: number) => () => {
    if (signaled) {
      process.exit(code)
    }
    signaled = true
    void (async () => {
      interrupt()
      await within(STOP_CEILING_MS, Promise.resolve(stop()))
      const archived = await within(ARCHIVE_CEILING_MS, archive())
      await within(PARK_CEILING_MS, park(archived === true))
      await close()
      process.exit(code)
    })()
  }
  const interrupted = onSignal(130)
  const terminated = onSignal(143)
  process.on('SIGINT', interrupted)
  process.on('SIGTERM', terminated)
  return () => {
    process.off('SIGINT', interrupted)
    process.off('SIGTERM', terminated)
  }
}
