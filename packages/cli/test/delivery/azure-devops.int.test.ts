import { createAzureDevopsForge } from '#cli/adapters/azure-devops/forge.ts'
import { describeForge } from './suite.ts'

describeForge({
  tool: 'az',
  create: (env, cwd) => createAzureDevopsForge({ cwd, env }),
  states: { passed: 'approved', failed: 'rejected', pending: 'running' },
  url: (id) => `https://dev.azure.test/org/proj/_git/repo/pullrequest/${id}`,
  isCreate: (call) => call.slice(1, 4).join(' ') === 'repos pr create',
  isUpdate: (call, id) =>
    call.slice(1, 4).join(' ') === 'repos pr update' && call[call.indexOf('--id') + 1] === String(id),
})
