import { createGithubForge } from '#cli/adapters/github/forge.ts'
import { describeForge } from './suite.ts'

describeForge({
  tool: 'gh',
  create: (env, cwd) => createGithubForge({ cwd, env }),
  states: { passed: 'SUCCESS', failed: 'FAILURE', pending: 'IN_PROGRESS', approval: 'ACTION_REQUIRED' },
  url: (id) => `https://github.test/o/r/pull/${id}`,
  isCreate: (call) => call.slice(1, 3).join(' ') === 'pr create',
  isUpdate: (call, id) => call.slice(1, 4).join(' ') === `pr edit ${id}`,
})
