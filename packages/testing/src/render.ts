import type { PromptContext } from '@bernard/contracts/prompt/context'

export function aPromptContext(): PromptContext {
  return {
    slots: {},
    forge: {},
    project: { name: 'Acme', language: 'French' },
    paths: { features: 'docs/features', scratch: 'tmp/factory' },
    harness: { name: 'claude-code', skillsDir: '.claude/skills', subagentTool: 'Agent', contextFile: 'CLAUDE.md' },
  }
}
