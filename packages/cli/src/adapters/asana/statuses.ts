import type { TrackerEvent } from '@bernard/contracts/tracker'

export interface Status {
  section?: string | undefined
  fields?: Record<string, string> | undefined
  completed?: boolean | undefined
}

export type Statuses = Partial<Record<TrackerEvent, Status>>

export interface CustomField {
  gid: string
  options: Map<string, string> | undefined
}

export interface Project {
  sections: Map<string, string>
  fields: Map<string, CustomField>
}

function sectionOf(project: Project, name: string): string {
  const gid = project.sections.get(name)
  if (gid === undefined) {
    throw new Error(`the Asana project has no section "${name}"`)
  }
  return gid
}

function optionOf(project: Project, [name, option]: [string, string]): [string, string] {
  const target = project.fields.get(name)
  const optionGid = target?.options?.get(option)
  if (target === undefined || optionGid === undefined) {
    throw new Error(`the Asana project has no option "${option}" of a field "${name}"`)
  }
  return [target.gid, optionGid]
}

export function updateOf(
  project: Project,
  { section, fields = {}, completed }: Status,
): { section: string | undefined; body: Record<string, unknown> | undefined } {
  const options = Object.entries(fields).map((entry) => optionOf(project, entry))
  const body = {
    ...(options.length > 0 && { custom_fields: Object.fromEntries(options) }),
    ...(completed !== undefined && { completed }),
  }
  return {
    section: section === undefined ? undefined : sectionOf(project, section),
    body: Object.keys(body).length > 0 ? body : undefined,
  }
}

export function labelOf({ section, fields = {}, completed }: Status): string {
  return [
    ...(section === undefined ? [] : [`section "${section}"`]),
    ...Object.entries(fields).map(([name, option]) => `${name} = ${option}`),
    ...(completed === undefined ? [] : [completed ? 'completed' : 'not completed']),
  ].join(', ')
}

export function projectProblems(project: Project, statuses: Statuses): string[] {
  return Object.entries(statuses).flatMap(([event, { section, fields = {} }]) => [
    ...(section === undefined || project.sections.has(section)
      ? []
      : [`the section "${section}" is not in the project (${event})`]),
    ...Object.entries(fields).flatMap(([name, option]) => {
      const target = project.fields.get(name)
      if (target === undefined) {
        return [`the field "${name}" is not on the project (${event})`]
      }
      if (target.options === undefined) {
        return [`the field "${name}" is not a single select (${event})`]
      }
      return target.options.has(option) ? [] : [`"${option}" is not an option of the field "${name}" (${event})`]
    }),
  ])
}
