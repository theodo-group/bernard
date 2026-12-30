import { heard } from '@bernard/testing/waits'

export function recorder<T>() {
  const items: T[] = []
  const listeners = new Set<() => void>()
  return {
    items,
    record: (item: T) => {
      items.push(item)
      for (const listener of listeners) {
        listener()
      }
    },
    reached: (count: number) =>
      heard(() => items.length >= count, {
        what: () => `${count} recorded, there being ${JSON.stringify(items)}`,
        subscribe: (changed) => {
          listeners.add(changed)
          return () => listeners.delete(changed)
        },
      }),
  }
}
