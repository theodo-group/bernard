import type { FactoryConfig } from '@bernard/contracts/config'
import type { NeutralTool } from '@bernard/contracts/frontmatter'
import { type GeneratedFile, type HarnessTarget, markdownDocument } from '@bernard/render/harness'
import type { RenderOutput } from '@bernard/render/render'

/** Pi has no built-in subagents (ADR-0008). Each core release pins the extension it was tested with. */
export const PI_SUBAGENTS_PACKAGE = 'npm:pi-subagents@0.76.0'

const TOOLS: Record<NeutralTool, string> = {
  read: 'read',
  write: 'write',
  edit: 'edit',
  bash: 'bash',
  grep: 'grep',
  find: 'find',
  ls: 'ls',
}

export const pi: HarnessTarget = {
  name: 'pi',
  renderedFolders: ['.pi/**'],
  unmerge: { '.pi/settings.json': unpinSubagentsPackage },
  context: {
    name: 'pi',
    skillsDir: '.pi/skills',
    subagentTool: 'subagent',
    contextFile: 'AGENTS.md',
  },
  emit(output: RenderOutput, config: FactoryConfig): GeneratedFile[] {
    const models = config.models.pi ?? {}
    return [
      ...output.skills.map((skill) => ({
        path: `.pi/skills/${skill.name}/SKILL.md`,
        // Pi ignores argument-hint; the other portable fields are honored.
        content: markdownDocument(
          {
            name: skill.frontmatter.name,
            description: skill.frontmatter.description,
            'disable-model-invocation': skill.frontmatter['disable-model-invocation'],
          },
          skill.body,
        ),
      })),
      ...output.agents.map(({ name, frontmatter, body }) => ({
        path: `.pi/agents/${name}.md`,
        content: markdownDocument(
          {
            name: frontmatter.name,
            description: frontmatter.description,
            tools: frontmatter.tools && [...new Set(frontmatter.tools.map((tool) => TOOLS[tool]))].join(', '),
            // Without a tier, the agent runs on the session's model.
            model: frontmatter.model && models[frontmatter.model],
            // Custom pi-subagents agents don't see AGENTS.md by default; reviewers need the project's rules.
            inheritProjectContext: true,
          },
          body,
        ),
      })),
      { path: '.pi/settings.json', mergeJson: pinSubagentsPackage },
    ]
  },
}

/** Adds the pinned pi-subagents package to `.pi/settings.json`, keeping the project's other settings. */
export function pinSubagentsPackage(existing: unknown): unknown {
  const { settings, others } = withoutSubagentsPackage(existing)
  return { ...settings, packages: [...others, PI_SUBAGENTS_PACKAGE] }
}

function unpinSubagentsPackage(existing: unknown): unknown {
  const { settings, others } = withoutSubagentsPackage(existing)
  const { packages: _, ...rest } = settings
  return others.length === 0 ? rest : { ...settings, packages: others }
}

function withoutSubagentsPackage(existing: unknown) {
  const settings = isRecord(existing) ? existing : {}
  const packages = Array.isArray(settings.packages) ? settings.packages : []
  const others = packages.filter((entry) => !(typeof entry === 'string' && /^npm:pi-subagents(@|$)/.test(entry)))
  return { settings, others }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}
