const GRAPH = {
  start: 'implement',
  steps: {
    implement: { onPass: 'validate', onExhausted: 'BLOCK' },
    validate: { onPass: 'code-review', onFail: 'implement', onExhausted: 'BLOCK' },
    'code-review': { onPass: 'pull-request', onFail: 'apply-review', onExhausted: 'pull-request' },
    'apply-review': { onPass: 'code-review', onExhausted: 'BLOCK' },
    'pull-request': { onPass: 'DONE', onExhausted: 'BLOCK' },
  },
  maxFailures: 2,
}

const AS_A_LIST = {
  upstream: [{ id: 'plan', mode: 'auto', policy: 'block' }],
  openQuestions: 'decide-and-log',
  maxCrashes: 2,
  delivery: { segments: {}, graphs: { ticket: GRAPH } },
}

const ON_BRANCH_OF_ITS_OWN = {
  ...AS_A_LIST,
  baseBranch: 'main',
  upstream: [{ id: 'plan', mode: 'auto' }],
  maxSilence: '15m',
  commandTimeout: '10m',
  delivery: { pullRequests: 'per-feature', segments: {}, graphs: { ticket: GRAPH } },
}

const AS_A_GRAPH = {
  ...ON_BRANCH_OF_ITS_OWN,
  upstream: {
    start: 'plan',
    steps: {
      plan: { onPass: 'tickets', onExhausted: 'BLOCK' },
      tickets: { onPass: 'DELIVER', onExhausted: 'BLOCK' },
    },
    maxFailures: 2,
  },
}

/** The pipeline of a record's start line and of a trace's opening line, as each released version that today's schema refuses wrote it. */
export const PAST_PIPELINES = {
  'v0.1.0': AS_A_LIST,
  'v0.1.1': AS_A_LIST,
  'v0.1.2': AS_A_LIST,
  'v0.1.3': ON_BRANCH_OF_ITS_OWN,
  'v0.1.4': AS_A_GRAPH,
}
