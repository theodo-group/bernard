import { describe, expect, it } from 'vitest'
import { OutcomeSchema } from './handoff.ts'
import { PipelineSchema } from './pipeline.ts'
import { AllowedPaths, parsePastLog, parsePastProgressLines, parseRecordLines } from './record.ts'

const outcome = { result: 'passed', decisions: [] }

const parsed = (line: object) => parseRecordLines(JSON.stringify(line), 'log.jsonl')

describe('the lines of a record', () => {
  it('parses a result line without usage, model or effort', () => {
    expect(parsed({ kind: 'result', step: 'build', attempt: 1, outcome })).toEqual([
      { kind: 'result', step: 'build', attempt: 1, outcome },
    ])
  })

  it('parses a result line with the usage, model and effort of its session', () => {
    const session = {
      usage: { durationMs: 1200, inputTokens: 10, costUsd: 0.5 },
      model: 'claude-opus-5-5',
      effort: 'high',
    }
    expect(parsed({ kind: 'result', step: 'build', attempt: 1, outcome, ...session })).toEqual([
      { kind: 'result', step: 'build', attempt: 1, outcome, ...session },
    ])
  })

  it('parses a crash line with and without usage, model and effort', () => {
    const crash = { kind: 'crash', step: 'build', attempt: 2, error: 'the session wrote nothing for 15m' }
    const session = { usage: { durationMs: 900 }, model: 'claude-haiku-5-5', effort: 'low' }
    expect(parsed(crash)).toEqual([crash])
    expect(parsed({ ...crash, ...session })).toEqual([{ ...crash, ...session }])
  })

  it('parses a line recorded before the machine usage was measured, which holds a duration only', () => {
    expect(parsed({ kind: 'result', step: 'lint', attempt: 1, outcome, usage: { durationMs: 40 } })).toEqual([
      { kind: 'result', step: 'lint', attempt: 1, outcome, usage: { durationMs: 40 } },
    ])
  })

  it.each(['result', 'crash'])('refuses an unknown effort on a %s line', (kind) => {
    const line = kind === 'result' ? { outcome } : { error: 'boom' }
    expect(() => parsed({ kind, step: 'build', attempt: 1, effort: 'extreme', ...line })).toThrow(/at effort/)
  })

  it('parses a result line with the machine usage its runner measured', () => {
    const usage = {
      durationMs: 61_000,
      costUsd: 0.5,
      cpuMs: 42_310,
      peakMemoryBytes: 734_003_200,
      machine: { runner: 'coder', platform: 'linux', method: 'pss-smaps' },
    }
    expect(parsed({ kind: 'result', step: 'build', attempt: 1, outcome, usage })).toEqual([
      { kind: 'result', step: 'build', attempt: 1, outcome, usage },
    ])
  })

  it('parses a crash line that holds the peak of memory of a stopped attempt, without its CPU time', () => {
    const usage = {
      durationMs: 900,
      peakMemoryBytes: 209_715_200,
      machine: { runner: 'local', platform: 'macos', method: 'footprint' },
    }
    const crash = { kind: 'crash', step: 'build', attempt: 2, error: 'the session was stopped', usage }
    expect(parsed(crash)).toEqual([crash])
  })

  it.each([
    ['runner', { runner: 'docker', platform: 'linux', method: 'pss-smaps' }],
    ['platform', { runner: 'local', platform: 'freebsd', method: 'pss-smaps' }],
  ])('refuses a machine with an unknown %s', (field, machine) => {
    const usage = { durationMs: 900, cpuMs: 300, machine }
    expect(() => parsed({ kind: 'result', step: 'build', attempt: 1, outcome, usage })).toThrow(
      new RegExp(`at usage\\.machine\\.${field}`),
    )
  })

  it('refuses a machine without a figure', () => {
    const machine = { runner: 'local', platform: 'linux', method: 'pss-smaps' }
    expect(() =>
      parsed({ kind: 'result', step: 'build', attempt: 1, outcome, usage: { durationMs: 900, machine } }),
    ).toThrow(/a machine goes with a CPU time or a peak of memory/)
  })

  it('refuses a figure without its machine', () => {
    expect(() =>
      parsed({ kind: 'result', step: 'build', attempt: 1, outcome, usage: { durationMs: 900, cpuMs: 300 } }),
    ).toThrow(/a machine goes with a CPU time or a peak of memory/)
  })

  it('refuses a usage without a duration', () => {
    expect(() => parsed({ kind: 'result', step: 'build', attempt: 1, outcome, usage: { inputTokens: 3 } })).toThrow(
      /at usage\.durationMs/,
    )
  })
})

describe('the retry line of a record', () => {
  it('parses a retry event with and without the step it retries from', () => {
    expect(parsed({ kind: 'event', event: { type: 'retry' } })).toEqual([{ kind: 'event', event: { type: 'retry' } }])
    expect(parsed({ kind: 'event', event: { type: 'retry', from: 'apply-review' } })).toEqual([
      { kind: 'event', event: { type: 'retry', from: 'apply-review' } },
    ])
  })

  it('refuses a retry event whose step is no step id', () => {
    expect(() => parsed({ kind: 'event', event: { type: 'retry', from: 'Apply Review' } })).toThrow()
  })
})

describe('the allow line of a record', () => {
  it('parses an allow event with its paths and who allowed them', () => {
    const line = JSON.stringify({ kind: 'event', event: { type: 'allow', paths: ['.github/x.yml'], by: 'Ada' } })

    expect(parseRecordLines(line, 'log.jsonl')).toEqual([
      { kind: 'event', event: { type: 'allow', paths: ['.github/x.yml'], by: 'Ada' } },
    ])
  })

  it('refuses an allow event with an invalid path', () => {
    const line = JSON.stringify({ kind: 'event', event: { type: 'allow', paths: ['/etc/passwd'], by: 'Ada' } })

    expect(() => parseRecordLines(line, 'log.jsonl')).toThrow()
  })

  it('keeps the restored paths of a result line', () => {
    const line = JSON.stringify({
      kind: 'result',
      step: 'implement',
      attempt: 1,
      outcome: { result: 'failed', decisions: [], restored: ['a.yml'] },
    })

    expect(parseRecordLines(line, 'log.jsonl')[0]).toMatchObject({ outcome: { restored: ['a.yml'] } })
  })
})

describe('the paths a human allows', () => {
  it('accepts relative paths and globs', () => {
    expect(AllowedPaths.parse(['.github/workflows/x.yml', 'infra/**'])).toEqual(['.github/workflows/x.yml', 'infra/**'])
  })

  it.each([
    ['an absolute path', '/etc/passwd'],
    ['a windows drive', 'C:\\x'],
    ['a parent segment', '../x.yml'],
    ['a parent segment inside', 'src/../../x.yml'],
    ['a record', 'docs/features/1/.pipeline/01/log.jsonl'],
    ['a blank entry', '  '],
    ['an empty entry', ''],
  ])('refuses %s', (_, path) => {
    expect(AllowedPaths.safeParse(['ok.yml', path]).success).toBe(false)
  })
})

describe('the outcome an agent answers with', () => {
  it('does not take the restored paths, which only the orchestrator sets', () => {
    const outcome = { result: 'failed', decisions: [], restored: ['a.yml'] }

    expect(OutcomeSchema.safeParse(outcome).success).toBe(false)
  })
})

describe('the tracked line of a record', () => {
  it('parses a tracked line with its ticket and tracker key', () => {
    const line = { kind: 'tracked', ticket: '01', trackerKey: 'EXP-5' }
    expect(parsed(line)).toEqual([line])
  })

  it('refuses a tracked line without a tracker key', () => {
    expect(() => parsed({ kind: 'tracked', ticket: '01' })).toThrow()
  })

  it('refuses a tracked line with an empty tracker key', () => {
    expect(() => parsed({ kind: 'tracked', ticket: '01', trackerKey: '' })).toThrow()
  })
})

describe('the step of a human intervention', () => {
  it.each([
    { type: 'retry' },
    { type: 'allow', paths: ['.github/x.yml'], by: 'Ada' },
    { type: 'block', reason: 'wait for the API' },
    { type: 'decisions.answered', answers: { q1: 'yes' } },
    { type: 'decisions.confirmed' },
    { type: 'gate.changesRequested', feedback: 'rename it' },
  ])('parses a $type event with and without the step it landed on', (event) => {
    expect(parsed({ kind: 'event', event })).toEqual([{ kind: 'event', event }])
    expect(parsed({ kind: 'event', event: { ...event, step: 'implement' } })).toEqual([
      { kind: 'event', event: { ...event, step: 'implement' } },
    ])
  })

  it('keeps apart the step a retry landed on and the step it retries from', () => {
    expect(parsed({ kind: 'event', event: { type: 'retry', from: 'implement', step: 'validate' } })).toEqual([
      { kind: 'event', event: { type: 'retry', from: 'implement', step: 'validate' } },
    ])
  })

  it('refuses an intervention whose step is no step id', () => {
    expect(() => parsed({ kind: 'event', event: { type: 'block', reason: 'x', step: 'BLOCK' } })).toThrow(
      /at event\.step/,
    )
  })
})

describe('the start line of a record', () => {
  const start = { kind: 'start', name: 'default', pipeline: {} }

  it('parses a start line without the factory it ran with, as records written before it was kept', () => {
    expect(parsed(start)).toEqual([expect.not.objectContaining({ factory: expect.anything() })])
  })

  it('parses a start line with the factory version, with and without the overlay commit', () => {
    const overlay = '3f2a9c0d1e4b5a6978a1b2c3d4e5f60718293a4b'
    expect(parsed({ ...start, factory: { version: '0.4.0' } })).toEqual([
      expect.objectContaining({ factory: { version: '0.4.0' } }),
    ])
    expect(parsed({ ...start, factory: { version: '0.4.0', overlay } })).toEqual([
      expect.objectContaining({ factory: { version: '0.4.0', overlay } }),
    ])
  })

  it('refuses a factory without its version', () => {
    expect(() => parsed({ ...start, factory: { overlay: 'abc' } })).toThrow(/at factory\.version/)
  })

  it('reads back the pipeline it was written with: the params of each prompt and the names of the subagents', () => {
    const [line] = parsed({ ...start, pipeline: PipelineSchema.parse({}) })
    const steps = line?.kind === 'start' ? line.pipeline.delivery.graphs.ticket?.steps : undefined
    expect(steps?.['code-review']).toMatchObject({
      prompt: { params: {} },
      subagents: ['review-quality', 'review-security-bugs', 'review-tests'],
    })
  })

  it('reads a pipeline recorded before it said whether it needs a feature, as one that requires it', () => {
    const { feature: _, ...recorded } = PipelineSchema.parse({ feature: 'generated' })
    const [line] = parsed({ ...start, pipeline: recorded })
    expect(line?.kind === 'start' ? line.pipeline.feature : undefined).toBe('required')
  })

  it('refuses a pipeline recorded with its open questions policy, which a resume cannot take', () => {
    const { decisions: _, ...recorded } = PipelineSchema.parse({})
    expect(() => parsed({ ...start, pipeline: { ...recorded, openQuestions: 'block' } })).toThrow(/openQuestions/)
  })

  it('refuses a pipeline whose agent step names a skill, as a past run wrote it', () => {
    const steps = { implement: { skill: 'implement', onPass: 'DONE' } }
    expect(() => parsed({ ...start, pipeline: { delivery: { graphs: { ticket: { steps } } } } })).toThrow()
  })
})

const decision = {
  id: 'rounding',
  question: 'Round the total per line or once?',
  choice: 'Once, on the total',
  why: 'The invoice spec sums before rounding.',
}

const pastParsed = (line: object) => parsePastProgressLines(JSON.stringify(line), 'log.jsonl')

describe('the decisions of a record', () => {
  it('keeps the decisions of a result line', () => {
    const decided = { result: 'passed', decisions: [decision] }
    expect(parsed({ kind: 'result', step: 'plan', attempt: 1, outcome: decided })).toEqual([
      { kind: 'result', step: 'plan', attempt: 1, outcome: decided },
    ])
  })

  it("keeps the human's answer beside the agent's choice on a changed decision", () => {
    const changed = {
      step: 'plan',
      kind: 'agent',
      attempt: 1,
      ...decision,
      answer: 'Per line',
      status: 'changed',
      detail: 'Round the total per line or once? Per line',
    }
    expect(parsed({ kind: 'decision', decision: changed })).toEqual([{ kind: 'decision', decision: changed }])
  })

  it.each(['taken-alone', 'confirmed'])('keeps a %s decision without an answer', (status) => {
    const kept = { step: 'plan', kind: 'agent', attempt: 1, ...decision, status, detail: decision.question }
    expect(parsed({ kind: 'decision', decision: kept })).toEqual([{ kind: 'decision', decision: kept }])
  })

  it('refuses a decision of no known status', () => {
    const asked = { step: 'plan', kind: 'agent', attempt: 1, ...decision, status: 'asked', detail: 'x' }
    expect(() => parsed({ kind: 'decision', decision: asked })).toThrow()
  })
})

describe('a record a run wrote before decisions', () => {
  const asked = { result: 'passed', openQuestions: [{ id: 'q1', question: 'Which currency?' }] }

  it('refuses its open questions where a resume reads them', () => {
    expect(() => parsed({ kind: 'result', step: 'plan', attempt: 1, outcome: asked })).toThrow(/decisions/)
  })

  it('refuses its answers to open questions where a resume reads them', () => {
    expect(() => parsed({ kind: 'event', event: { type: 'questions.answered', answers: { q1: 'EUR' } } })).toThrow()
  })

  it('refuses its open questions logged as a decision where a resume reads them', () => {
    const logged = { step: 'plan', kind: 'open-questions', detail: 'Which currency?' }
    expect(() => parsed({ kind: 'decision', decision: logged })).toThrow()
  })

  it('reads a result line holding open questions, as no decision', () => {
    expect(pastParsed({ kind: 'result', step: 'plan', attempt: 1, outcome: asked })).toEqual([
      { kind: 'result', step: 'plan', attempt: 1, outcome: { ...asked, decisions: [] } },
    ])
  })

  it('reads the answers a human gave to open questions', () => {
    const event = { type: 'questions.answered', answers: { q1: 'EUR' }, step: 'plan' }
    expect(pastParsed({ kind: 'event', event })).toEqual([{ kind: 'event', event }])
  })

  it('reads open questions logged as a decision under decide-and-log', () => {
    const logged = { step: 'plan', kind: 'open-questions', detail: 'Which currency?' }
    expect(pastParsed({ kind: 'decision', decision: logged })).toEqual([{ kind: 'decision', decision: logged }])
  })

  it('reads its start line, whose pipeline holds the open questions policy', () => {
    const { decisions: _, ...recorded } = PipelineSchema.parse({})
    const start = { kind: 'start', name: 'default', pipeline: { ...recorded, openQuestions: 'block' } }
    const text = [start, { kind: 'result', step: 'plan', attempt: 1, outcome: asked }]
      .map((line) => JSON.stringify(line))
      .join('\n')
    const { start: read, lines } = parsePastLog(text, 'log.jsonl')
    expect(read.pipeline.upstream.start).toBe('tickets')
    expect(lines).toEqual([{ kind: 'result', step: 'plan', attempt: 1, outcome: { ...asked, decisions: [] } }])
  })
})
