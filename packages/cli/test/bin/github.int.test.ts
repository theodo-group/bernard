import { mkdirSync, mkdtempSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { githubGitProject, runOnGithub } from '#cli-test/helpers/bin-fixtures.ts'
import { recordFile } from '#cli-test/helpers/records-on-remote.ts'

const ENV = { GITHUB_TRACKER_REPO: 'acme/app', GITHUB_TRACKER_PROJECT: 'acme/1', GH_TOKEN: 'secret' }
const TOKEN = 'ghp-not-a-known-shape'
const ISSUES = [
  { number: 331, title: 'Export invoices', body: 'As CSV.' },
  { number: 332, title: 'A pull request', body: '', pullRequest: true },
]

describe('bernard run on a GitHub tracker', () => {
  it.each(['331', '#331'])(
    "starts the feature issue-331 from %s, records the key #331, and sets the issue's fields on the project board",
    async (key) => {
      const cwd = githubGitProject()
      const { stderr, state } = await runOnGithub(cwd, {
        key,
        issues: ISSUES,
        env: ENV,
        until: 'feature issue-331: run',
      })

      const log = recordFile(cwd, 'docs/features/issue-331/.pipeline/feature/log.jsonl')
      expect(log, stderr).toBeDefined()
      const [start] = (log ?? '').split('\n').map((line) => JSON.parse(line || '{}'))
      expect(start).toMatchObject({ kind: 'start', trackerKey: '#331', input: '# Export invoices\n\nAs CSV.' })
      expect(state.items).toMatchObject([
        { issue: 331, fields: { Status: 'Dev team', 'Team progress': 'In progress' } },
      ])
    },
  )

  it('refuses a pull request number as not an issue', async () => {
    const { status, stderr, state } = await runOnGithub(githubGitProject(), { key: '332', issues: ISSUES, env: ENV })
    expect(status).not.toBe(0)
    expect(stderr).toContain("the tracker issue 332 is not an issue of the tracker's project")
    expect(state.items).toEqual([])
  })

  it('names the missing variables', async () => {
    const { status, stderr } = await runOnGithub(githubGitProject(), {
      key: '331',
      issues: ISSUES,
      env: { PATH: withGh('exit 1') },
    })
    expect(status).not.toBe(0)
    expect(stderr).toContain(
      'set GITHUB_TRACKER_REPO, GITHUB_TRACKER_PROJECT and GH_TOKEN (or sign in with gh auth login) in',
    )
  })

  it('names the missing variables on a machine without gh', async () => {
    const bin = mkdtempSync(join(tmpdir(), 'factory-no-gh-'))
    mkdirSync(bin, { recursive: true })
    symlinkSync(process.execPath, join(bin, 'node'))
    const { status, stderr } = await runOnGithub(githubGitProject(), {
      key: '331',
      issues: ISSUES,
      env: { PATH: bin },
    })
    expect(status).not.toBe(0)
    expect(stderr).toContain(
      'set GITHUB_TRACKER_REPO, GITHUB_TRACKER_PROJECT and GH_TOKEN (or sign in with gh auth login) in',
    )
  })

  it('keeps GH_TOKEN over the token of gh auth token', async () => {
    const { stderr, state } = await runOnGithub(githubGitProject(), {
      key: '331',
      issues: ISSUES,
      env: { ...ENV, PATH: withGh('echo other') },
      until: 'feature issue-331: run',
    })
    expect(stderr).not.toContain('answered 401')
    expect(state.items).toMatchObject([{ issue: 331 }])
  })

  it('takes the token of gh auth token when GH_TOKEN is unset', async () => {
    const cwd = githubGitProject()
    const { GH_TOKEN: _token, ...noToken } = ENV
    const { stderr, state } = await runOnGithub(cwd, {
      key: '331',
      issues: ISSUES,
      env: { ...noToken, PATH: withGh('echo secret') },
      until: 'feature issue-331: run',
    })
    expect(stderr).not.toContain('GH_TOKEN')
    expect(state.items).toMatchObject([{ issue: 331 }])
  })

  it.each([
    ['GH_TOKEN', { ...ENV, GH_TOKEN: TOKEN }],
    [
      'the token of gh auth token',
      {
        GITHUB_TRACKER_REPO: ENV.GITHUB_TRACKER_REPO,
        GITHUB_TRACKER_PROJECT: ENV.GITHUB_TRACKER_PROJECT,
        PATH: withGh(`echo ${TOKEN}`),
      },
    ],
  ])('redacts %s from the record, though no overlay declares it', async (_, env) => {
    const cwd = githubGitProject()
    const { stderr } = await runOnGithub(cwd, {
      key: '331',
      issues: [{ number: 331, title: 'Export invoices', body: `Call it with ${TOKEN}.` }],
      env,
      token: TOKEN,
      until: 'feature issue-331: run',
    })

    const log = recordFile(cwd, 'docs/features/issue-331/.pipeline/feature/log.jsonl')
    expect(log, stderr).toContain('Call it with [REDACTED:GH_TOKEN].')
    expect(log).not.toContain(TOKEN)
  })
})

/** A PATH whose `gh` runs `script`, in front of the machine's. */
function withGh(script: string): string {
  const dir = mkdtempSync(join(tmpdir(), 'factory-gh-'))
  writeFileSync(join(dir, 'gh'), `#!/bin/sh\n${script}\n`, { mode: 0o755 })
  // biome-ignore lint/style/noProcessEnv: the run finds node and git on the machine's PATH
  return `${dir}:${process.env.PATH}`
}
