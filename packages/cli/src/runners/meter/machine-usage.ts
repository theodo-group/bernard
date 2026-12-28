import type { UsageRunner } from '@bernard/contracts/record/usage'
import type { MachineUsage } from '@bernard/orchestrator/step/step'
import { quote } from '#cli/runners/shell.ts'
import { METERS } from './meters.ts'

const TIMES = /^(\d+)m(\d+(?:[.,]\d+)?)s\s+(\d+)m(\d+(?:[.,]\d+)?)s$/

export const measureScript = (folder: string) =>
  [
    `printf '%s\\n' "$(head -n 1 ${quote(`${folder}/usage.method`)} 2>/dev/null)"`,
    `printf '%s\\n' "$(head -n 1 ${quote(`${folder}/usage.peak`)} 2>/dev/null)"`,
    `printf '%s\\n' "$(sed -n 2p ${quote(`${folder}/usage.cpu`)} 2>/dev/null)"`,
  ].join('\n')

const MEASURED_LINES = 3

export const splitMeasured = (text: string) => {
  const lines = text.split('\n')
  return { measured: lines.slice(0, MEASURED_LINES).join('\n'), rest: lines.slice(MEASURED_LINES).join('\n') }
}

const seconds = (minutes: string, rest: string) => Number(minutes) * 60 + Number(rest.replace(',', '.'))

function cpuOf(line: string): number | undefined {
  const found = TIMES.exec(line)
  if (found === null) {
    return undefined
  }
  const [, userMinutes = '', user = '', systemMinutes = '', system = ''] = found
  return Math.round((seconds(userMinutes, user) + seconds(systemMinutes, system)) * 1000)
}

function peakOf(line: string): number | undefined {
  const bytes = /^\d+$/.test(line) ? Number(line) : 0
  return bytes > 0 ? bytes : undefined
}

export function machineUsage(measured: string, runner: UsageRunner): MachineUsage {
  const [method = '', peak = '', cpu = ''] = measured.split('\n').map((line) => line.trim())
  const meter = METERS.find((known) => known.method === method)
  const cpuMs = cpuOf(cpu)
  const peakMemoryBytes = peakOf(peak)
  if (meter === undefined || (cpuMs === undefined && peakMemoryBytes === undefined)) {
    return {}
  }
  return {
    ...(cpuMs !== undefined && { cpuMs }),
    ...(peakMemoryBytes !== undefined && { peakMemoryBytes }),
    machine: { runner, platform: meter.platform, method: meter.method },
  }
}
