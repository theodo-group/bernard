import { CORE_HANDOFFS } from '@bernard/contracts/handoffs/index'
import { describe, expect, it } from 'vitest'
import { z } from 'zod'
import { type HandoffNode, handoffTree } from './handoff-tree.ts'

const CHECKS = { command: 'pnpm check', green: true }

const HANDOFFS: Record<string, Record<string, unknown>> = {
  implement: {
    criteria: [
      { criterion: 'A draft report is submitted', tests: ['submit.test.ts:12', 'submit.test.ts:30'] },
      { criterion: 'A submitted report is read-only', tests: [] },
    ],
    findingsFrom: null,
    verdicts: [],
    checks: CHECKS,
  },
  validate: {
    checks: { command: 'pnpm check', green: false },
    criteria: [{ criterion: 'A draft report is submitted', tests: ['submit.test.ts:12'], holds: true }],
    findings: [
      {
        class: 'acceptance-gap',
        criterion: 'A submitted report is read-only',
        finding: 'PUT /reports/:id still edits a submitted report.',
        fix: 'Refuse the edit with a 409.',
      },
    ],
  },
  'code-review': {
    bundle: 'tmp/factory/review/ticket-02.bundle.md',
    reviewers: [
      { reviewer: 'review-quality', files: 4, reviewed: 4 },
      { reviewer: 'review-security-bugs', files: 4, reviewed: 4 },
      { reviewer: 'review-tests', files: 4, reviewed: 0 },
    ],
    findings: [],
    counts: { blocking: 0, major: 0, minor: 0, nit: 0 },
  },
  'apply-review': {
    findingsFrom: 'ticket-02/code-review-1',
    verdicts: [{ finding: 0, severity: 'nit', verdict: 'deferred' }],
    checks: CHECKS,
  },
  optimise: {
    summary: 'One cause behind most failures.',
    causes: [
      {
        lens: 'failures',
        key: 'failure:validate:acceptance-gap',
        id: 'Criteria left untested',
        rank: 'minor',
        cost: '3 attempts in 2 features',
        change: 'None: a minor cause.',
        action: 'none',
        reason: 'minor',
      },
    ],
  },
  hygiene: {
    summary: 'Read 1 file of 2.',
    read: ['src/reports.ts'],
    skipped: ['docs/**'],
    findings: [{ file: 'src/reports.ts', problem: 'A query in a loop.', fix: 'Load the reports at once.' }],
  },
  prepare: { summary: 'Merged the base branch in.' },
  describe: {
    summary: 'Described the feature.',
    description: { kind: 'feature', featureTitle: 'feat: expense reports', featureSection: 'Expense reports.' },
  },
  'ci-fix': { summary: 'Fixed the failing check.' },
  report: { summary: 'Reported the run.' },
}

const tree = (step: string) => {
  const handoff = HANDOFFS[step] ?? {}
  z.strictObject(CORE_HANDOFFS[step] ?? {}).parse(handoff)
  return handoffTree(handoff)
}

const field = (node: HandoffNode, key: string) =>
  node.kind === 'fields' ? node.fields.find((f) => f.key === key)?.node : undefined

describe('the handoff of a core step', () => {
  it('shows a list of fields for every core handoff', () => {
    expect(Object.keys(CORE_HANDOFFS).map((step) => tree(step).kind)).toEqual(
      Object.keys(CORE_HANDOFFS).map(() => 'fields'),
    )
  })

  it('shows an array of objects as a table, one column per key, and folds the arrays in its cells', () => {
    expect(field(tree('implement'), 'criteria')).toEqual({
      kind: 'table',
      size: 2,
      folded: false,
      columns: ['criterion', 'tests'],
      rows: [
        [
          { kind: 'value', text: 'A draft report is submitted' },
          {
            kind: 'list',
            size: 2,
            folded: true,
            items: [
              { kind: 'value', text: 'submit.test.ts:12' },
              { kind: 'value', text: 'submit.test.ts:30' },
            ],
          },
        ],
        [{ kind: 'value', text: 'A submitted report is read-only' }, { kind: 'empty' }],
      ],
    })
  })

  it('opens a nested object of the handoff as fields, its boolean as a flag', () => {
    expect(field(tree('validate'), 'checks')).toEqual({
      kind: 'fields',
      size: 2,
      folded: false,
      fields: [
        { key: 'command', node: { kind: 'value', text: 'pnpm check' } },
        { key: 'green', node: { kind: 'flag', value: false } },
      ],
    })
  })

  it('leaves a cell a row lacks empty', () => {
    const findings = field(tree('validate'), 'findings')
    expect(findings?.kind === 'table' && findings.columns).toEqual(['class', 'criterion', 'finding', 'fix'])
  })

  it('shows null and an empty array as empty', () => {
    const implement = tree('implement')
    expect([field(implement, 'findingsFrom'), field(implement, 'verdicts')]).toEqual([
      { kind: 'empty' },
      { kind: 'empty' },
    ])
  })

  it('shows numbers as values', () => {
    const counts = field(tree('code-review'), 'counts')
    expect(counts?.kind === 'fields' && counts.fields[0]).toEqual({
      key: 'blocking',
      node: { kind: 'value', text: '0' },
    })
  })
})

describe('a handoff of an overlay', () => {
  const handoff = {
    summary: 'Added the submit route.\nThe report is locked once submitted.',
    rationale: 'x'.repeat(81),
    baseBranch: 'develop',
    routes: ['POST /reports/:id/submit', 'GET /reports'],
    review: { rounds: { first: ['a'], second: [] } },
    mixed: [1, { a: 1 }],
    note: '',
  }
  const overlay = handoffTree(handoff)

  it('shows a multi-line or long string as a text block, a short one as a value', () => {
    expect(['summary', 'rationale', 'baseBranch'].map((key) => field(overlay, key)?.kind)).toEqual([
      'text',
      'text',
      'value',
    ])
  })

  it('shows an empty string as empty', () => {
    expect(field(overlay, 'note')).toEqual({ kind: 'empty' })
  })

  it('shows an empty handoff as empty', () => {
    expect(handoffTree({})).toEqual({ kind: 'empty' })
  })

  it('shows an array of scalars as a list', () => {
    expect(field(overlay, 'routes')).toEqual({
      kind: 'list',
      size: 2,
      folded: false,
      items: [
        { kind: 'value', text: 'POST /reports/:id/submit' },
        { kind: 'value', text: 'GET /reports' },
      ],
    })
  })

  it('folds an object nested in an object, one level per click', () => {
    expect(field(overlay, 'review')).toEqual({
      kind: 'fields',
      size: 1,
      folded: false,
      fields: [
        {
          key: 'rounds',
          node: {
            kind: 'fields',
            size: 2,
            folded: true,
            fields: [
              {
                key: 'first',
                node: { kind: 'list', size: 1, folded: true, items: [{ kind: 'value', text: 'a' }] },
              },
              { key: 'second', node: { kind: 'empty' } },
            ],
          },
        },
      ],
    })
  })

  it('shows an array mixing scalars and objects as a list, its objects folded', () => {
    expect(field(overlay, 'mixed')).toEqual({
      kind: 'list',
      size: 2,
      folded: false,
      items: [
        { kind: 'value', text: '1' },
        {
          kind: 'fields',
          size: 1,
          folded: true,
          fields: [{ key: 'a', node: { kind: 'value', text: '1' } }],
        },
      ],
    })
  })
})

describe('a URL in a handoff', () => {
  const longUrl = `https://github.com/theodo-group/bernard/pull/91/files#diff-${'a'.repeat(64)}`
  const handoff = {
    pullRequest: 'https://example.com/a',
    page: 'http://example.com/a',
    trace: longUrl,
    sentence: 'see https://example.com now',
    followed: 'https://example.com/a\nthen some text',
    script: 'javascript:alert(1)',
    ftp: 'ftp://example.com/a',
    data: 'data:text/plain,hello',
    scheme: 'https://',
    sources: { issue: 'https://example.com/issues/91' },
    tickets: [{ id: '01', pr: 'https://example.com/pull/1' }],
    pages: ['https://example.com/docs', 'docs'],
  }
  const urls = handoffTree(handoff)

  it('shows a string that is entirely an http or https URL as a link to it', () => {
    expect([field(urls, 'pullRequest'), field(urls, 'page')]).toEqual([
      { kind: 'link', url: 'https://example.com/a' },
      { kind: 'link', url: 'http://example.com/a' },
    ])
  })

  it('shows a URL over 80 characters as a link, not a text block', () => {
    expect(longUrl.length).toBeGreaterThan(80)
    expect(field(urls, 'trace')).toEqual({ kind: 'link', url: longUrl })
  })

  it('leaves a URL inside a sentence or followed by a line of text as text', () => {
    expect([field(urls, 'sentence'), field(urls, 'followed')]).toEqual([
      { kind: 'value', text: 'see https://example.com now' },
      { kind: 'text', text: 'https://example.com/a\nthen some text' },
    ])
  })

  it('leaves a javascript, ftp or data URL, and a scheme with no host, as text', () => {
    expect(['script', 'ftp', 'data', 'scheme'].map((key) => field(urls, key))).toEqual([
      { kind: 'value', text: 'javascript:alert(1)' },
      { kind: 'value', text: 'ftp://example.com/a' },
      { kind: 'value', text: 'data:text/plain,hello' },
      { kind: 'value', text: 'https://' },
    ])
  })

  it('shows a URL as a link in a nested object, a table cell and a list item', () => {
    const sources = field(urls, 'sources')
    const tickets = field(urls, 'tickets')
    const pages = field(urls, 'pages')
    expect([
      sources?.kind === 'fields' && sources.fields[0]?.node,
      tickets?.kind === 'table' && tickets.rows[0]?.[1],
      pages?.kind === 'list' && pages.items,
    ]).toEqual([
      { kind: 'link', url: 'https://example.com/issues/91' },
      { kind: 'link', url: 'https://example.com/pull/1' },
      [
        { kind: 'link', url: 'https://example.com/docs' },
        { kind: 'value', text: 'docs' },
      ],
    ])
  })

  it('makes the same URL a link whatever the name of its field', () => {
    expect(handoffTree({ anything: 'https://example.com/a', summary: 'https://example.com/a' })).toEqual({
      kind: 'fields',
      size: 2,
      folded: false,
      fields: [
        { key: 'anything', node: { kind: 'link', url: 'https://example.com/a' } },
        { key: 'summary', node: { kind: 'link', url: 'https://example.com/a' } },
      ],
    })
  })
})
