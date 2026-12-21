import type { Usage } from './trace.ts'

type Machine = NonNullable<Usage['machine']>

interface RunPeak {
  machine: Machine
  bytes: number
}

export function runPeaks(
  attempts: { startedAt: string; endedAt?: string | undefined; usage?: Usage | undefined }[],
): RunPeak[] {
  const groups = new Map<string, { machine: Machine; edges: { at: number; bytes: number }[] }>()
  for (const { startedAt, endedAt, usage } of attempts) {
    if (usage?.machine === undefined || usage.peakMemoryBytes === undefined || endedAt === undefined) {
      continue
    }
    const { machine, peakMemoryBytes: bytes } = usage
    const key = [machine.runner, machine.platform, machine.method].join(' ')
    const group = groups.get(key) ?? { machine, edges: [] }
    group.edges.push({ at: Date.parse(startedAt), bytes }, { at: Date.parse(endedAt), bytes: -bytes })
    groups.set(key, group)
  }
  return [...groups.values()]
    .map(({ machine, edges }) => {
      let current = 0
      let bytes = 0
      for (const edge of edges.sort((a, b) => a.at - b.at || b.bytes - a.bytes)) {
        current += edge.bytes
        bytes = Math.max(bytes, current)
      }
      return { machine, bytes }
    })
    .sort((a, b) => b.bytes - a.bytes)
}
