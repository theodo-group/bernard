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
