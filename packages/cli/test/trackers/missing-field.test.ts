import { afterEach, describe, expect, it, vi } from 'vitest'
import { createAsanaTracker } from '#cli/adapters/asana/tracker.ts'
import { createGithubTracker } from '#cli/adapters/github/tracker.ts'
import { createJiraTracker } from '#cli/adapters/jira/tracker.ts'

const jira = createJiraTracker(
  { baseUrl: 'https://acme.test', email: 'dev@acme.test', apiToken: 'secret', project: 'DATA' },
  { statuses: {}, create: { issueType: 'Task', linkType: 'Blocks' } },
)
const github = createGithubTracker(
  { token: 'secret', repo: 'acme/app', project: 'acme/1' },
  { statuses: {}, create: { issueType: 'Task' } },
)
const asana = createAsanaTracker({ token: 'secret', project: '12' }, { statuses: {}, create: {} })

describe('a tracker whose answer lacks a field', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it.each([
    { name: 'Jira', tracker: jira, answer: {}, missing: 'key' },
    { name: 'GitHub', tracker: github, answer: {}, missing: 'number' },
    { name: 'Asana', tracker: asana, answer: { data: {} }, missing: 'gid' },
  ])(
    'refuses the issue $name creates, rather than naming it "undefined"',
    async ({ name, tracker, answer, missing }) => {
      vi.stubGlobal('fetch', async () => new Response(JSON.stringify(answer)))

      await expect(tracker.create({ title: 'A ticket', markdown: 'Do it.' })).rejects.toThrow(
        `${name} answered no \`${missing}\``,
      )
    },
  )
})
