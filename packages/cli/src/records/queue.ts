export function serialQueues() {
  const tails = new Map<string, Promise<unknown>>()

  return {
    run<T>(key: string, task: () => Promise<T>): Promise<T> {
      const next = (tails.get(key) ?? Promise.resolve()).then(task)
      tails.set(
        key,
        next.catch(() => undefined),
      )
      return next
    },

    async idle(): Promise<void> {
      for (;;) {
        const before = new Map(tails)
        await Promise.all(before.values())
        if ([...tails].every(([key, tail]) => before.get(key) === tail)) {
          return
        }
      }
    },
  }
}
