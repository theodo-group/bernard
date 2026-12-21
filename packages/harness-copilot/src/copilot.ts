import type { FactoryConfig } from '@bernard/contracts/config'
import type { NeutralTool } from '@bernard/contracts/frontmatter'
import { type GeneratedFile, type HarnessTarget, markdownDocument } from '@bernard/render/harness'
import type { RenderOutput } from '@bernard/render/render'
import { copilotModels } from './models.ts'

/** Copilot's tool aliases for custom agents: `execute` is the shell, `search` finds files and text. */
const TOOLS: Record<NeutralTool, string> = {
  read: 'read',
  write: 'edit',
  edit: 'edit',
  bash: 'execute',
  grep: 'search',
  find: 'search',
  ls: 'search',
}

export const copilot: HarnessTarget = {
  name: 'copilot',
  renderedFolders: ['.github/agents/**', '.github/skills/**'],
  context: {
    name: 'copilot',
    skillsDir: '.github/skills',
    subagentTool: 'task',
    contextFile: 'AGENTS.md',
  },
  emit(output: RenderOutput, config: FactoryConfig): GeneratedFile[] {
    const models = copilotModels(config)
    return [
      ...output.skills.flatMap((skill) => [
        {
          path: `.github/skills/${skill.name}/SKILL.md`,
          // Copilot ignores argument-hint; the other portable fields are honored.
          content: markdownDocument(
            {
              name: skill.frontmatter.name,
              description: skill.frontmatter.description,
              'disable-model-invocation': skill.frontmatter['disable-model-invocation'],
            },
            skill.body,
          ),
        },
        ...skill.files.map((file) => ({ path: `.github/skills/${skill.name}/${file.path}`, content: file.content })),
      ]),
      ...output.agents.map(({ name, frontmatter, body }) => ({
        path: `.github/agents/${name}.agent.md`,
        content: markdownDocument(
          {
            name: frontmatter.name,
            description: frontmatter.description,
            tools: frontmatter.tools && [...new Set(frontmatter.tools.map((tool) => TOOLS[tool]))],
            // Without a tier, the agent runs on the session's model.
            model: frontmatter.model && models[frontmatter.model],
          },
          body,
        ),
      })),
    ]
  },
}
