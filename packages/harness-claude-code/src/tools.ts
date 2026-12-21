import type { NeutralTool } from '@bernard/contracts/frontmatter'

const TOOLS: Record<NeutralTool, string> = {
  read: 'Read',
  write: 'Write',
  edit: 'Edit',
  bash: 'Bash',
  grep: 'Grep',
  find: 'Glob',
  ls: 'Glob',
}

export const claudeCodeTools = (tools: readonly NeutralTool[]): string[] => [
  ...new Set(tools.map((tool) => TOOLS[tool])),
]
