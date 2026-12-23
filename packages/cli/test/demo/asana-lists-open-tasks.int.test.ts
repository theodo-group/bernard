import { readEnv } from '@bernard/contracts/env'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { ASANA_ENV } from '#cli/adapters/asana/env.ts'
import { createAsanaTracker } from '#cli/adapters/asana/tracker.ts'
import { startDemoStub } from '#cli-test/helpers/fakes/demo-stubs.ts'

const TOKEN = 'secret'
const PROJECT = '1200000000000001'

const stubOf = (state?: unknown) => startDemoStub({ name: 'asana', env: { ASANA_TOKEN: TOKEN }, state })

const trackerOn = (url: string) =>
  createAsanaTracker(readEnv(ASANA_ENV, { ASANA_TOKEN: TOKEN, ASANA_PROJECT: PROJECT, ASANA_API_URL: url }), {
    statuses: {},
  })

const listed = (url: string, query: string) =>
  fetch(`${url}/projects/${PROJECT}/tasks?${query}`, { headers: { authorization: `Bearer ${TOKEN}` } })

const tasksOf = (count: number, completed: (index: number) => boolean) =>
  Array.from({ length: count }, (_, index) => ({
    gid: String(1300000000000000 + index),
    name: `Task ${index}`,
    html_notes: '',
    inProject: true,
    section: index % 2 === 0 ? 'To do' : 'Review',
    fields: {},
    completed: completed(index),
    tags: [],
    moves: [],
  }))

describe('the open tasks of the Asana stub of the demo', () => {
  let seeded: Awaited<ReturnType<typeof stubOf>>

  beforeAll(async () => {
    seeded = await stubOf()
  })
  afterAll(() => seeded.stop())

  it("lists the incomplete tasks of the seed's project, in its order, with their section", async () => {
    expect(await trackerOn(seeded.url).open()).toEqual({
      issues: [
        { key: '1200000000000101', title: 'Expense reports', status: 'To do' },
        { key: '1200000000000102', title: 'Expense storage and rules', status: 'To do' },
        { key: '1200000000000103', title: 'Submit an expense', status: 'To do' },
        { key: '1200000000000104', title: 'Monthly summary', status: 'To do' },
        { key: '1200000000000106', title: 'Receipt photos', status: 'In progress' },
        { key: '1200000000000107', title: 'Expense approval', status: 'Review' },
      ],
      partial: false,
    })
  })

  it('keeps the completed tasks without completed_since', async () => {
    const answer = await (await listed(seeded.url, 'limit=100')).json()

    expect(answer.data.map(({ gid }: { gid: string }) => gid)).toEqual([
      '1200000000000101',
      '1200000000000102',
      '1200000000000103',
      '1200000000000104',
      '1200000000000106',
      '1200000000000107',
      '1200000000000108',
    ])
    expect(answer.next_page).toBeNull()
  })

  it.each(['0', '101'])('refuses a page of %s tasks with 400', async (limit) => {
    expect((await listed(seeded.url, `limit=${limit}`)).status).toBe(400)
  })

  it('answers 404 for the tasks of another project', async () => {
    const response = await fetch(`${seeded.url}/projects/1200000000000009/tasks`, {
      headers: { authorization: `Bearer ${TOKEN}` },
    })

    expect(response.status).toBe(404)
  })

  it('reads every page of a list longer than one page, without the completed tasks', async () => {
    const many = await stubOf({ tasks: tasksOf(232, (index) => index === 0 || index === 150), dependencies: [] })
    try {
      const { issues, partial } = await trackerOn(many.url).open()

      expect(issues.map(({ key }) => key)).toEqual(
        Array.from({ length: 232 }, (_, index) => index)
          .filter((index) => index !== 0 && index !== 150)
          .map((index) => String(1300000000000000 + index)),
      )
      expect(issues.slice(0, 2).map(({ status }) => status)).toEqual(['Review', 'To do'])
      expect(partial).toBe(false)
    } finally {
      many.stop()
    }
  })

  it('stops at 500 tasks and marks the list partial when more are incomplete', async () => {
    const more = await stubOf({ tasks: tasksOf(501, () => false), dependencies: [] })
    try {
      const { issues, partial } = await trackerOn(more.url).open()

      expect(issues).toHaveLength(500)
      expect(issues.at(-1)?.key).toBe('1300000000000499')
      expect(partial).toBe(true)
    } finally {
      more.stop()
    }
  })
})
