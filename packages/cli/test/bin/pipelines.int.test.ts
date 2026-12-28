import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { jiraGitProject, runOnJira } from '#cli-test/helpers/projects/bin-fixtures.ts'
import { recordFile } from '#cli-test/helpers/records/records-on-remote.ts'

describe('bernard', () => {
  describe('named pipelines', () => {
    const issue = {
      key: 'DATA-12',
      summary: 'Export invoices',
      description: { type: 'doc', version: 1, content: [] },
    }
    // biome-ignore lint/style/noProcessEnv: the run finds git on the machine's PATH
    const { PATH = '', HOME = '' } = process.env
    const machine = { PATH, HOME, GH_TOKEN: 'not used before a session' }
    const startOf = (cwd: string) =>
      JSON.parse((recordFile(cwd, 'docs/features/data-12/.pipeline/feature/log.jsonl') ?? '').split('\n')[0] || '{}')

    it('runs the pipeline --pipeline names and records its name', async () => {
      const cwd = jiraGitProject()
      await runOnJira(cwd, {
        key: 'DATA-12',
        issue,
        machine,
        until: 'feature data-12: run',
        args: ['--pipeline', 'other'],
      })
      expect(startOf(cwd)).toMatchObject({ kind: 'start', name: 'other', pipeline: { upstream: { start: 'triage' } } })
      const [run] = readdirSync(join(cwd, 'tmp/factory/runs'))
      const trace = readFileSync(join(cwd, 'tmp/factory/runs', run ?? '', 'events.jsonl'), 'utf8')
      const runPipeline = trace
        .split('\n')
        .map((line) => JSON.parse(line || '{}'))
        .find((e) => e.type === 'run.pipeline')
      expect(runPipeline).toMatchObject({ pipelineName: 'other' })
    })

    it('runs the core optimise pipeline with no declaration, upstream scope and tickets as commands', async () => {
      const cwd = jiraGitProject()
      await runOnJira(cwd, {
        key: 'DATA-12',
        issue,
        machine,
        until: 'feature data-12: run',
        args: ['--pipeline', 'optimise'],
      })
      expect(startOf(cwd)).toMatchObject({
        kind: 'start',
        name: 'optimise',
        pipeline: {
          upstream: {
            start: 'scope',
            steps: {
              scope: { command: 'bernard optimise scope' },
              tickets: { command: 'bernard optimise tickets' },
            },
          },
        },
      })
    })

    it('names the pipeline the record started with in the trace of a resumed run', async () => {
      const cwd = jiraGitProject()
      await runOnJira(cwd, {
        key: 'DATA-12',
        issue,
        machine,
        until: 'feature data-12: run',
        args: ['--pipeline', 'other'],
      })
      const { stderr } = await runOnJira(cwd, {
        key: 'DATA-12',
        issue,
        machine,
        until: 'resumed from its records',
        command: 'resume',
      })
      const resumes = readdirSync(join(cwd, 'tmp/factory/runs')).filter(
        (run) => JSON.parse(readFileSync(join(cwd, 'tmp/factory/runs', run, 'run.json'), 'utf8')).command === 'resume',
      )
      expect(resumes, stderr).toHaveLength(1)
      const events = readFileSync(join(cwd, 'tmp/factory/runs', resumes[0] ?? '', 'events.jsonl'), 'utf8')
        .split('\n')
        .map((line) => JSON.parse(line || '{}'))
      expect(events.filter((e) => e.type === 'run.pipeline')).toMatchObject([{ pipelineName: 'other' }])
    })

    it('runs the default pipeline without --pipeline', async () => {
      const cwd = jiraGitProject()
      await runOnJira(cwd, { key: 'DATA-12', issue, machine, until: 'feature data-12: run' })
      expect(startOf(cwd)).toMatchObject({ kind: 'start', name: 'main', pipeline: { upstream: { start: 'plan' } } })
    })
  })
})
