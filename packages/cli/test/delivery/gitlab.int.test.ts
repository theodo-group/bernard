import { createGitlabForge } from '#cli/adapters/gitlab/forge.ts'
import { describeForge } from './suite.ts'

describeForge({
  tool: 'glab',
  create: (env, cwd) => createGitlabForge({ type: 'gitlab', host: 'gitlab.com' }, { cwd, env }),
  states: { passed: 'success', failed: 'failed', pending: 'running', approval: 'manual' },
  url: (id) => `https://gitlab.test/g/p/-/merge_requests/${id}`,
  isCreate: (call) => call.includes('POST') && call.includes('projects/:id/merge_requests'),
  isUpdate: (call, id) => call.includes('PUT') && call.includes(`projects/:id/merge_requests/${id}`),
})
