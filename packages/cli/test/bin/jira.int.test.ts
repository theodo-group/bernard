import { describe, expect, it } from 'vitest'
import { jiraGitProject, runOnJira } from '#cli-test/helpers/projects/bin-fixtures.ts'
import { recordFile } from '#cli-test/helpers/records/records-on-remote.ts'

describe('bernard', () => {
  it('starts the feature of an issue named after its key, its key and its input in the start line of its record', async () => {
    const cwd = jiraGitProject()
    const issue = {
      key: 'DATA-12',
      summary: 'Export invoices',
      description: {
        type: 'doc',
        version: 1,
        content: [{ type: 'paragraph', content: [{ type: 'text', text: 'As CSV.' }] }],
      },
    }
    // biome-ignore lint/style/noProcessEnv: the run finds git on the machine's PATH
    const { PATH = '', HOME = '' } = process.env
    // The run waits on the interactive step once started: it is stopped there.
    const machine = { PATH, HOME, GH_TOKEN: 'not used before a session' }
    const { stderr } = await runOnJira(cwd, { key: 'DATA-12', issue, machine, until: 'feature data-12: run' })

    const log = recordFile(cwd, 'docs/features/data-12/.pipeline/feature/log.jsonl')
    expect(log, stderr).toBeDefined()
    const [start] = (log ?? '').split('\n').map((line) => JSON.parse(line || '{}'))
    expect(start).toMatchObject({ kind: 'start', trackerKey: 'DATA-12', input: '# Export invoices\n\nAs CSV.' })
  })

  it('redacts the Jira token from the record, though no overlay declares it', async () => {
    const cwd = jiraGitProject()
    const token = 'ATATT3xFfGF0-not-a-known-shape'
    const issue = {
      key: 'DATA-12',
      summary: 'Export invoices',
      description: {
        type: 'doc',
        version: 1,
        content: [{ type: 'paragraph', content: [{ type: 'text', text: `Call it with ${token}.` }] }],
      },
    }
    // biome-ignore lint/style/noProcessEnv: the run finds git on the machine's PATH
    const { PATH = '', HOME = '' } = process.env
    const machine = { PATH, HOME, GH_TOKEN: 'not used before a session' }
    const { stderr } = await runOnJira(cwd, { key: 'DATA-12', issue, machine, token, until: 'feature data-12: run' })

    const log = recordFile(cwd, 'docs/features/data-12/.pipeline/feature/log.jsonl')
    expect(log, stderr).toContain('Call it with [REDACTED:JIRA_API_TOKEN].')
    expect(log).not.toContain(token)
  })

  it("stamps its log lines with the date and time of the machine's zone, to the second", async () => {
    const cwd = jiraGitProject()
    const issue = { key: 'DATA-12', summary: 'Export invoices', description: { type: 'doc', version: 1, content: [] } }
    // biome-ignore lint/style/noProcessEnv: the run finds git on the machine's PATH
    const { PATH = '', HOME = '' } = process.env
    const machine = { PATH, HOME, GH_TOKEN: 'not used before a session', TZ: 'Pacific/Kiritimati' }
    const before = Math.floor(Date.now() / 1000) * 1000

    const { stdout, stderr } = await runOnJira(cwd, { key: 'DATA-12', issue, machine, until: 'feature data-12: run' })

    const stamp = /^\[(\d{4}-\d{2}-\d{2}) (\d{2}:\d{2}:\d{2})\] feature data-12: run .+ started, in /m.exec(stdout)
    expect(stamp, stderr).not.toBeNull()
    const at = Date.parse(`${stamp?.[1]}T${stamp?.[2]}+14:00`)
    expect(at).toBeGreaterThanOrEqual(before)
    expect(at).toBeLessThanOrEqual(Date.now())
  })
})
