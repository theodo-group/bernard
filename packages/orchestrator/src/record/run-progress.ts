import type { FeatureRun } from '#orchestrator/feature/feature-run.ts'

export class RunProgress {
  readonly observing: boolean
  readonly #stop: () => void
  // Until a live step ends or a human sends an event, every step the machines ask for follows from the records
  // alone: the stopped run had started it.
  #progressed: boolean
  #divergence: Error | undefined

  constructor({ observing, progressed, stop }: { observing: boolean; progressed: boolean; stop: () => void }) {
    this.observing = observing
    this.#progressed = progressed
    this.#stop = stop
  }

  get progressed(): boolean {
    return this.#progressed
  }

  get divergence(): Error | undefined {
    return this.#divergence
  }

  advance(): void {
    this.#progressed = true
  }

  diverge(error: Error): Error {
    this.#divergence ??= error
    queueMicrotask(this.#stop)
    return error
  }
}

export async function replayed(run: Pick<FeatureRun, 'replaying' | 'linesToReplay' | 'divergence'>): Promise<void> {
  let left = run.linesToReplay()
  for (let still = 0; still < 1000 && left > 0 && run.divergence === undefined; ) {
    await new Promise((resolve) => setTimeout(resolve, 0))
    const now = run.linesToReplay()
    still = now < left ? 0 : still + 1
    left = now
  }
  if (run.divergence !== undefined) {
    throw run.divergence
  }
  if (run.replaying().length > 0) {
    throw new Error(`records not replayed to the end: ${run.replaying().join(', ')}`)
  }
}
