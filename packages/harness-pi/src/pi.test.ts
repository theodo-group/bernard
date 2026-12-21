import { factoryConfigSchema } from '@bernard/contracts/config'
import type { RenderOutput } from '@bernard/render/render'
import { describe, expect, it } from 'vitest'
import { PI_SUBAGENTS_PACKAGE, pi, pinSubagentsPackage } from './pi.ts'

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
      frontmatter: { name: 'review-tests', description: 'Reviews tests.', tools: ['read', 'find'], model: 'deep' },
      body: 'Prompt.\n',
    },
  ],
  overrides: [],
}

const config = (models?: Record<string, string>) =>
  factoryConfigSchema({ 'claude-code': [], pi: [], copilot: [] }).parse({
    harness: 'pi',
    project: { name: 'Acme' },
    adapters: { forge: { type: 'github' } },
    models: models && { pi: models },
  })

const contentOf = (path: string, models?: Record<string, string>) => {
  const file = pi.emit(output, config(models)).find((f) => f.path === path)
  return file && 'content' in file ? file.content : undefined
}

describe('pi', () => {
  it('writes skills without the fields Pi ignores', () => {
    const skill = contentOf('.pi/skills/review/SKILL.md')
    expect(skill).toContain('disable-model-invocation: true')
    expect(skill).not.toContain('argument-hint')
    expect(contentOf('.pi/skills/review/scripts/run.mjs')).toBe('run()\n')
  })

  it('writes pi-subagents agents that inherit the project context', () => {
    const agent = contentOf('.pi/agents/review-tests.md')
    expect(agent).toContain('tools: read, find')
    expect(agent).toContain('inheritProjectContext: true')
    expect(agent).not.toContain('model:')
  })

  it('emits a model only when the overlay maps the tier', () => {
    expect(contentOf('.pi/agents/review-tests.md', { deep: 'anthropic/claude-opus-5-5' })).toContain(
      'model: anthropic/claude-opus-5-5',
    )
  })

  it('pins pi-subagents in settings.json and keeps the project settings', () => {
    expect(pinSubagentsPackage({ theme: 'dark', packages: ['npm:other@1.0.0', 'npm:pi-subagents@0.1.0'] })).toEqual({
      theme: 'dark',
      packages: ['npm:other@1.0.0', PI_SUBAGENTS_PACKAGE],
    })
    expect(pinSubagentsPackage(undefined)).toEqual({ packages: [PI_SUBAGENTS_PACKAGE] })
  })
})
