import { describe, expect, it } from 'vitest'
import { machineUsage, splitMeasured } from './machine-usage.ts'

const PSS = { runner: 'coder', platform: 'linux', method: 'pss-smaps' }

describe('the machine usage the runner reads in a step folder', () => {
  it('holds the peak of memory and the CPU time of the children, user and system summed, with the meter’s machine', () => {
    expect(machineUsage('pss-smaps\n734003200\n1m2.250s 0m0.130s\n', 'coder')).toEqual({
      cpuMs: 62_380,
      peakMemoryBytes: 734_003_200,
      machine: PSS,
    })
  })

  it('names the platform of the meter that measured, and the runner it ran on', () => {
    expect(machineUsage('footprint\n209715200\n0m0.500s 0m0.250s', 'local')).toEqual({
      cpuMs: 750,
      peakMemoryBytes: 209_715_200,
      machine: { runner: 'local', platform: 'macos', method: 'footprint' },
    })
  })

  it('reads a CPU time written with a decimal comma', () => {
    expect(machineUsage('pss-smaps\n\n0m1,500s 0m0,020s', 'coder')).toEqual({ cpuMs: 1520, machine: PSS })
  })

  it('keeps a CPU time of 0, which the attempt measured', () => {
    expect(machineUsage('pss-smaps\n\n0m0.000s 0m0.000s', 'coder')).toEqual({ cpuMs: 0, machine: PSS })
  })

  it.each([
    ['missing', ''],
    ['garbled', '0m0.004s'],
    ['the shell’s own line', 'user 0.01'],
  ])('gives no CPU time for a %s `times` line, and keeps the peak', (_, cpu) => {
    expect(machineUsage(`pss-smaps\n104857600\n${cpu}`, 'coder')).toEqual({
      peakMemoryBytes: 104_857_600,
      machine: PSS,
    })
  })

  it.each([
    ['of 0', '0'],
    ['that is no number', '12 MB'],
  ])('gives no peak of memory for a reading %s, never 0', (_, peak) => {
    expect(machineUsage(`pss-smaps\n${peak}\n0m0.100s 0m0.000s`, 'coder')).toEqual({ cpuMs: 100, machine: PSS })
  })

  it('gives no figure and no machine when neither the peak nor the CPU time could be read', () => {
    expect(machineUsage('pss-smaps\n\n', 'coder')).toEqual({})
  })

  it.each([
    ['no meter ran', ''],
    ['the meter is unknown', 'cgroup'],
  ])('gives no figure when %s', (_, method) => {
    expect(machineUsage(`${method}\n104857600\n0m0.100s 0m0.000s`, 'coder')).toEqual({})
  })
})

describe('the output of a turn that reads the measure with the command’s result', () => {
  it('splits the three lines of the measure from the result that follows them', () => {
    expect(splitMeasured('pss-smaps\n1024\n0m0.100s 0m0.000s\n{"result":"passed"}\n')).toEqual({
      measured: 'pss-smaps\n1024\n0m0.100s 0m0.000s',
      rest: '{"result":"passed"}\n',
    })
  })
})
