import { describe, expect, it } from 'vitest'
import { asanaGitProject, runOnAsana } from '#cli-test/helpers/projects/bin-fixtures.ts'
import { recordFile } from '#cli-test/helpers/records/records-on-remote.ts'

const PROJECT = '1200000000000001'
const TASK = {
  gid: '1201234567890123',
  name: 'Export invoices',
  htmlNotes: '<body>As <strong>CSV</strong>.</body>',
  projects: [PROJECT],
}
// biome-ignore lint/style/noProcessEnv: the run finds node and git on the machine's PATH
const { PATH = '', HOME = '' } = process.env
const MACHINE = { PATH, HOME, GH_TOKEN: 'not used before a session', ASANA_TOKEN: 't', ASANA_PROJECT: PROJECT }

describe('bernard run on an Asana tracker', () => {
  it('starts the feature task-1201234567890123 from its gid, records the gid, and moves the task to the section of inReview', async () => {
    const cwd = asanaGitProject()
    const { stderr, writes } = await runOnAsana(cwd, {
      key: TASK.gid,
      task: TASK,
      machine: MACHINE,
      project: PROJECT,
      until: `${TASK.gid}: moved to section "In progress" (started)`,
    })

    const log = recordFile(cwd, `docs/features/task-${TASK.gid}/.pipeline/feature/log.jsonl`)
    expect(log, stderr).toBeDefined()
    const [start] = (log ?? '').split('\n').map((line) => JSON.parse(line || '{}'))
    expect(start).toMatchObject({ kind: 'start', trackerKey: TASK.gid, input: '# Export invoices\n\nAs **CSV**.' })
    expect(writes, stderr).toEqual([
      { method: 'POST', url: '/sections/302/addTask', body: { data: { task: TASK.gid } } },
    ])
  })

  it('refuses a task outside the project', async () => {
    const { status, stderr, writes } = await runOnAsana(asanaGitProject(), {
      key: TASK.gid,
      task: { ...TASK, projects: ['1299999999999999'] },
      machine: MACHINE,
      project: PROJECT,
    })
    expect(status).not.toBe(0)
    expect(stderr).toContain(`the tracker issue ${TASK.gid} is not an issue of the tracker's project`)
    expect(writes).toEqual([])
  })

  it('names the missing variables', async () => {
    const { status, stderr } = await runOnAsana(asanaGitProject(), {
      key: TASK.gid,
      task: TASK,
      machine: { PATH, HOME },
      project: PROJECT,
    })
    expect(status).not.toBe(0)
    expect(stderr).toContain('`adapters.tracker` is Asana: set ASANA_TOKEN and ASANA_PROJECT in')
  })

  it('redacts the Asana token from the record, though no overlay declares it', async () => {
    const cwd = asanaGitProject()
    const token = 'asana-pat-not-a-known-shape'
    const { stderr } = await runOnAsana(cwd, {
      key: TASK.gid,
      task: { ...TASK, htmlNotes: `<body>Call it with ${token}.</body>` },
      machine: { ...MACHINE, ASANA_TOKEN: token },
      project: PROJECT,
      token,
      until: `feature task-${TASK.gid}: run`,
    })

    const log = recordFile(cwd, `docs/features/task-${TASK.gid}/.pipeline/feature/log.jsonl`)
    expect(log, stderr).toContain('Call it with [REDACTED:ASANA_TOKEN].')
    expect(log).not.toContain(token)
  })
})
