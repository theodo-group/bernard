import { describe, expect, it } from 'vitest'
import { cliProject } from '#cli-test/helpers/projects/cli-project.ts'

const CONFIG = `export default {
  harness: 'claude-code',
  project: { name: 'Acme' },
  adapters: { forge: { type: 'github' }, runner: { type: 'local' } },
  defaultPipeline: 'main',
}
`

const PIPELINES = `export default { pipelines: {
  main: {
    upstream: { start: 'plan', steps: { plan: { prompt: 'plan', onPass: 'tickets' }, tickets: { prompt: 'tickets', onPass: 'DELIVER' } } },
    downstream: { start: 'report', steps: { report: { prompt: 'report', onPass: 'DONE' } } },
    delivery: { graphs: { ticket: { start: 'build', steps: { build: { prompt: 'build', onPass: 'ticket-report' }, 'ticket-report': { segment: 'ticket-report', exits: { reported: 'DONE' } } } } } },
  },
} }
`

describe('a run on Google Vertex AI', { timeout: 120_000 }, () => {
  it('gives the step sessions the Vertex settings set, and none of the token and API key also set', async ({
    onTestFinished,
  }) => {
    const project = cliProject({ config: CONFIG, pipelines: PIPELINES }, onTestFinished)

    const { status, output } = await project.bernard(['run', 'invoices', '--foreground'], {
      CLAUDE_CODE_USE_VERTEX: '1',
      ANTHROPIC_VERTEX_PROJECT_ID: 'acme-ai',
      CLOUD_ML_REGION: 'global',
      VERTEX_REGION_CLAUDE_HAIKU_4_5: 'us-east5',
      GOOGLE_APPLICATION_CREDENTIALS: '/keys/acme.json',
      ANTHROPIC_DEFAULT_OPUS_MODEL: 'claude-opus-5-5',
      CLAUDE_CODE_AUTO_MODE_MODEL: 'claude-sonnet-5-5',
      ANTHROPIC_API_KEY: 'sk-ant-api-key',
    })

    expect(status, output).toBe(0)
    expect(output).toContain(
      'Claude Code sessions use Google Vertex AI, project acme-ai; CLAUDE_CODE_OAUTH_TOKEN is set too and not used; ANTHROPIC_API_KEY is set too and not used',
    )
    expect(project.claude.variables('build', '01').toSorted()).toEqual([
      'ANTHROPIC_DEFAULT_OPUS_MODEL=claude-opus-5-5',
      'ANTHROPIC_VERTEX_PROJECT_ID=acme-ai',
      'CLAUDE_CODE_AUTO_MODE_MODEL=claude-sonnet-5-5',
      'CLAUDE_CODE_DISABLE_BACKGROUND_TASKS=1',
      'CLAUDE_CODE_USE_VERTEX=1',
      'CLOUD_ML_REGION=global',
      'GOOGLE_APPLICATION_CREDENTIALS=/keys/acme.json',
      'VERTEX_REGION_CLAUDE_HAIKU_4_5=us-east5',
    ])
  })
})
