import { chmodSync, existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it, type TestContext } from 'vitest'
import { cliProject } from '#cli-test/helpers/projects/cli-project.ts'

const OVERLAY = {
  config: `export default {
  harness: 'claude-code',
  project: { name: 'Acme' },
  models: { claudeCode: { effort: { deep: 'high' } } },
  adapters: { forge: { type: 'github' }, runner: { type: 'local' } },
  defaultPipeline: 'main',
}
`,
  pipelines: `export default { pipelines: {
  main: {
    upstream: { start: 'plan', steps: { plan: { prompt: 'plan', onPass: 'tickets' }, tickets: { prompt: 'tickets', onPass: 'DELIVER' } } },
    delivery: { graphs: { ticket: { start: 'build', steps: { build: { prompt: 'build', model: 'deep', onPass: 'review' }, review: { gate: true, onPass: 'report' }, report: { prompt: 'report', onPass: 'DONE' } } } } },
  },
} }
`,
}

const LOCAL = `export default { harness: 'copilot', models: { copilot: { deep: 'gpt-deep' } } }\n`

const fakeCopilot = (log: string) => `#!${process.execPath}
const { appendFileSync } = require('node:fs')
const args = process.argv.slice(2)
const at = args.indexOf('--model')
const model = at === -1 ? undefined : args[at + 1]
const step = args[1].match(/"step": "([^"]+)"/)[1]
const prompt = args[1].match(/<step>\\n([^]*?)\\n<\\/step>/)[1]
appendFileSync(${JSON.stringify(log)}, JSON.stringify({ step, prompt, model }) + '\\n')
const outcome = { result: 'passed', decisions: [] }
if (step === 'tickets') outcome.tickets = [{ id: '01', title: 'Ticket 01', dependsOn: [] }]
const content = '\`\`\`json\\n' + JSON.stringify({ outcome, handoff: { summary: 'done' } }) + '\\n\`\`\`'
console.log(JSON.stringify({ type: 'assistant.message', data: { content } }))
console.log(JSON.stringify({ type: 'result', exitCode: 0 }))
`

function projectWithLocalCopilot(onTestFinished: TestContext['onTestFinished']) {
  const project = cliProject(OVERLAY, onTestFinished)
  const log = join(project.root, 'copilot-sessions')
  const copilot = join(project.claude.bin, 'copilot')
  writeFileSync(copilot, fakeCopilot(log))
  chmodSync(copilot, 0o755)
  writeFileSync(join(project.cwd, '.factory/factory.local.ts'), LOCAL)
  const sessions = () =>
    readFileSync(log, 'utf8')
      .trim()
      .split('\n')
      .map((line) => JSON.parse(line))
  return { ...project, sessions }
}

const harnessesTraced = (cwd: string) => {
  const runs = join(cwd, 'tmp/factory/runs')
  return readdirSync(runs)
    .map((run) => join(runs, run, 'events.jsonl'))
    .filter((trace) => existsSync(trace))
    .flatMap((trace) => readFileSync(trace, 'utf8').trim().split('\n'))
    .map((line) => JSON.parse(line))
    .filter((event) => event.type === 'run.pipeline')
    .map((event) => event.harness)
}

describe('a local copilot over a team on claude-code', { timeout: 120_000 }, () => {
  it("runs and resumes the sessions on Copilot, from the prompts of the team's steps", async ({ onTestFinished }) => {
    const project = projectWithLocalCopilot(onTestFinished)
    const env = { GH_TOKEN: 'token' }

    const ran = await project.bernard(['run', 'invoices', '--foreground'], env)

    expect(ran.output).toContain('ticket 01  waiting on a human at review')
    expect(project.sessions()).toEqual([
      { step: 'plan', prompt: 'plan' },
      { step: 'tickets', prompt: 'tickets' },
      { step: 'build', prompt: 'build', model: 'gpt-deep' },
    ])
    expect(harnessesTraced(project.cwd)).toEqual(['copilot'])

    const resumed = await project.bernard(['resume', 'invoices', '-t', '01', '--approve', '--foreground'], env)

    expect(resumed.output).toContain('ticket 01: DONE')
    expect(project.sessions().slice(3)).toEqual([{ step: 'report', prompt: 'report' }])
    expect(harnessesTraced(project.cwd)).toEqual(['copilot', 'copilot'])
    expect(project.claude.sessions()).toEqual([])
  })
})
