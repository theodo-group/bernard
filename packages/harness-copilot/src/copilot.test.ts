import { factoryConfigSchema } from '@bernard/contracts/config'
import type { RenderOutput } from '@bernard/render/render'
import { describe, expect, it } from 'vitest'
import { copilot } from './copilot.ts'

const output: RenderOutput = {
  skills: [
    {
      name: 'review',
      frontmatter: {
        name: 'review',
        description: 'Reviews.',
        'disable-model-invocation': true,
        'argument-hint': '[ref]',
      },
      body: 'Body.\n',
      files: [{ path: 'scripts/run.mjs', content: 'run()\n' }],
    },
  ],
  agents: [
    {
      name: 'review-tests',
      frontmatter: {
        name: 'review-tests',
        description: 'Reviews tests.',
        tools: ['read', 'grep', 'find', 'bash'],
        model: 'deep',
      },
      body: 'Prompt.\n',
    },
  ],
  overrides: [],
}

const config = (models?: Record<string, string>) =>
  factoryConfigSchema({ 'claude-code': [], pi: [], copilot: [] }).parse({
    harness: 'copilot',
    project: { name: 'Acme' },
    adapters: { forge: { type: 'github' } },
    models: models && { copilot: models },
  })

const contentOf = (path: string, models?: Record<string, string>) => {
  const file = copilot.emit(output, config(models)).find((f) => f.path === path)
  return file && 'content' in file ? file.content : undefined
}

describe('copilot', () => {
  it('writes skills in .github/skills without the fields Copilot ignores', () => {
    const skill = contentOf('.github/skills/review/SKILL.md')
    expect(skill).toContain('disable-model-invocation: true')
    expect(skill).not.toContain('argument-hint')
    expect(contentOf('.github/skills/review/scripts/run.mjs')).toBe('run()\n')
  })

  it("writes custom agents with Copilot's tool aliases, each once", () => {
    const agent = contentOf('.github/agents/review-tests.agent.md')
    expect(agent).toContain('name: review-tests')
    expect(agent).toMatch(/tools:\n\s+- read\n\s+- search\n\s+- execute\n/)
    expect(agent).toContain('Prompt.')
    expect(agent).not.toContain('model:')
  })

  it('emits a model only when the overlay maps the tier', () => {
    expect(contentOf('.github/agents/review-tests.agent.md', { deep: 'claude-opus-4.5' })).toContain(
      'model: claude-opus-4.5',
    )
  })
})
