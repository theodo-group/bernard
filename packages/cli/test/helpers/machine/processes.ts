import { heard } from '@bernard/testing/waits'

export const alive = (pid: number) => {
  try {
    process.kill(pid, 0)
    return true
  } catch {
    return false
  }
}

export function gone(pid: number): Promise<void> {
  return heard(() => !alive(pid), {
    what: () => `the process ${pid} to end`,
    // WARNING: a poll, as no event tells the end of a process that is not a child of this one.
    subscribe: (changed) => {
      const poll = setInterval(changed, 50)
      return () => clearInterval(poll)
    },
  })
}
