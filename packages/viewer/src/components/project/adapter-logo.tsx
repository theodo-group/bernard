import { Cloud, CodeFork, Database, Display, FileText, Pulse, Server, Ticket } from '@gravity-ui/icons'
import type { ComponentType } from 'react'
import { type SimpleIcon, siCoder, siGit, siGithub, siGitlab, siJira } from 'simple-icons'

type Icon = ComponentType<{ className?: string }>

export const PORT_ICON: Record<'tracker' | 'forge' | 'runner' | 'records' | 'telemetry', Icon> = {
  tracker: Ticket,
  forge: CodeFork,
  runner: Server,
  records: Database,
  telemetry: Pulse,
}

const BRANDS: Record<string, SimpleIcon> = {
  github: siGithub,
  gitlab: siGitlab,
  jira: siJira,
  coder: siCoder,
  branch: siGit,
}

const GENERIC: Record<string, Icon> = {
  'azure-devops': Cloud,
  local: Display,
  jsonl: FileText,
}

// Warning: the brands are drawn in the text colour, not their own, so a dark logo such as GitHub's stays visible in dark mode.
export function AdapterLogo({ type, className = 'size-5' }: { type: string; className?: string }) {
  const brand = BRANDS[type]
  if (brand !== undefined) {
    return (
      <svg aria-hidden className={className} fill="currentColor" viewBox="0 0 24 24">
        <path d={brand.path} />
      </svg>
    )
  }
  const Generic = GENERIC[type] ?? Server
  return <Generic aria-hidden className={className} />
}
