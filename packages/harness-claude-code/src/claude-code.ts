import type { FactoryConfig } from '@bernard/contracts/config'
import type { NeutralTool } from '@bernard/contracts/frontmatter'
import { type GeneratedFile, type HarnessTarget, markdownDocument } from '@bernard/render/harness'
import type { RenderOutput } from '@bernard/render/render'
import { claudeCodeEfforts, claudeCodeModels } from './models.ts'
import { addSyncHook, SYNC_HOOK_SCRIPT, SYNC_HOOK_SCRIPT_CONTENT } from './sync-hook.ts'

const TOOLS: Record<NeutralTool, string> = {
  read: 'Read',
  write: 'Write',
  edit: 'Edit',
  bash: 'Bash',
  grep: 'Grep',
  find: 'Glob',
  ls: 'Glob',
}

export const claudeCode: HarnessTarget = {
  name: 'claude-code',
  renderedFolders: ['.claude/**'],
  context: {
    name: 'claude-code',
    skillsDir: '.claude/skills',
    subagentTool: 'Agent',
    contextFile: 'CLAUDE.md',
  },
  emit(output: RenderOutput, config: FactoryConfig): GeneratedFile[] {
    const models = claudeCodeModels(config)
    const efforts = claudeCodeEfforts(config)
    return [
      ...output.skills.flatMap((skill) => [
        { path: `.claude/skills/${skill.name}/SKILL.md`, content: markdownDocument(skill.frontmatter, skill.body) },
        ...skill.files.map((file) => ({ path: `.claude/skills/${skill.name}/${file.path}`, content: file.content })),
      ]),
      ...output.agents.map(({ name, frontmatter, body }) => ({
        path: `.claude/agents/${name}.md`,
        content: markdownDocument(
          {
            name: frontmatter.name,
            description: frontmatter.description,
            tools: frontmatter.tools && [...new Set(frontmatter.tools.map((tool) => TOOLS[tool]))].join(', '),
            model: frontmatter.model && models[frontmatter.model],
            effort: frontmatter.model && efforts[frontmatter.model],
          },
          body,
        ),
      })),
      { path: SYNC_HOOK_SCRIPT, content: SYNC_HOOK_SCRIPT_CONTENT },
      { path: '.claude/settings.json', mergeJson: addSyncHook },
    ]
  },
}
