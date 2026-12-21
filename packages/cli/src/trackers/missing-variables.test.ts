import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { createAsanaTracker } from '#cli/adapters/asana/tracker.ts'
import { createGithubTracker } from '#cli/adapters/github/tracker.ts'
import { createJiraTracker } from '#cli/adapters/jira/tracker.ts'
import { MissingVariablesError } from './missing-variables.ts'

const repo = join(import.meta.dirname, '..', '..', '..', '..')

const anchorsOf = (page: string) =>
  [...readFileSync(join(repo, page), 'utf8').matchAll(/^#+ (.+)$/gm)].map(([, heading = '']) =>
    heading
      .toLowerCase()
      .replace(/[^\w -]/g, '')
      .replaceAll(' ', '-'),
  )

function refusalOf(create: () => unknown): MissingVariablesError {
  try {
    create()
  } catch (error) {
    if (error instanceof MissingVariablesError) {
      return error
    }
  }
  throw new Error('the tracker named no missing variable')
}

describe('a tracker whose variables are missing', () => {
  it.each([
    { tracker: 'Jira', create: () => createJiraTracker({}, { statuses: {} }) },
    { tracker: 'GitHub', create: () => createGithubTracker({}, { statuses: {} }) },
    { tracker: 'Asana', create: () => createAsanaTracker({}, { statuses: {} }) },
  ])('points to the section of the guide that sets up $tracker', ({ tracker, create }) => {
    const { needed, guide } = refusalOf(create)
    const [page = '', anchor = ''] = guide.split('#')

    expect(needed).toContain(`\`adapters.tracker\` is ${tracker}: set `)
    expect(anchor).toContain(tracker.toLowerCase())
    expect(anchorsOf(page)).toContain(anchor)
  })
})
