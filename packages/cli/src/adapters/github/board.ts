import type { TrackerEvent } from '@bernard/contracts/tracker'
import { field } from './api.ts'

interface Option {
  id: string
  name: string
}

/** A field of the project board; `options` is set for a single-select one only. */
interface BoardField {
  id: string
  options: Option[] | undefined
}

export interface Board {
  id: string
  fields: Map<string, BoardField>
}

export type Statuses = Partial<Record<TrackerEvent, Record<string, string>>>
export type Graphql = (query: string, variables: Record<string, unknown>) => Promise<unknown>

const PROJECT_FIELDS = `id fields(first: 100) { nodes { ... on ProjectV2FieldCommon { id name } ... on ProjectV2SingleSelectField { options { id name } } } }`
const ITEMS_QUERY = `query($owner: String!, $name: String!, $number: Int!) {
  repository(owner: $owner, name: $name) {
    issue(number: $number) {
      id
      projectItems(first: 50) {
        nodes {
          id
          project { id }
          fieldValues(first: 50) {
            nodes { ... on ProjectV2ItemFieldSingleSelectValue { optionId name field { ... on ProjectV2FieldCommon { id name } } } }
          }
        }
      }
    }
  }
}`
const ADD_MUTATION = `mutation($input: AddProjectV2ItemByIdInput!) { addProjectV2ItemById(input: $input) { item { id } } }`
const SET_MUTATION = `mutation($input: UpdateProjectV2ItemFieldValueInput!) { updateProjectV2ItemFieldValue(input: $input) { projectV2Item { id } } }`

/** The Projects (v2) board `owner/number`, owned by an organization or a user. */
export async function readBoard(
  graphql: Graphql,
  { owner, number }: { owner: string; number: string },
): Promise<Board> {
  const failures: string[] = []
  let found: unknown
  for (const kind of ['organization', 'user'] as const) {
    found = await projectOf(kind).catch((error: unknown) => {
      failures.push(String(error))
    })
    if (found) {
      break
    }
  }
  if (!found) {
    throw new Error(`no project ${owner}/${number} answers: ${failures.join(' | ')}`)
  }
  return boardFrom(found)

  async function projectOf(kind: 'organization' | 'user'): Promise<unknown> {
    const data = await graphql(
      `query($login: String!, $number: Int!) { ${kind}(login: $login) { projectV2(number: $number) { ${PROJECT_FIELDS} } } }`,
      { login: owner, number: Number(number) },
    )
    return field(field(data, kind), 'projectV2')
  }
}

/** What the configured statuses name that the board lacks. */
export function boardProblems(board: Board, statuses: Statuses): string[] {
  return Object.entries(statuses).flatMap(([event, mapped]) =>
    Object.entries(mapped).flatMap(([name, option]) => {
      const target = board.fields.get(name)
      if (target === undefined) {
        return [`the field "${name}" is not on the project board (${event})`]
      }
      if (target.options === undefined) {
        return [`the field "${name}" is not a single select (${event})`]
      }
      return target.options.some((candidate) => candidate.name === option)
        ? []
        : [`"${option}" is not an option of the field "${name}" (${event})`]
    }),
  )
}

/** Sets the fields of an event on the issue's item of the board, adding the issue to the board first when it is not there. Returns what it set, for the trace. */
export async function setFields(
  graphql: Graphql,
  {
    board,
    mapped,
    issue,
  }: { board: Board; mapped: Record<string, string>; issue: { owner: string; name: string; number: number } },
): Promise<string> {
  const targets = Object.entries(mapped).map(([name, option]) => {
    const target = board.fields.get(name)
    const optionId = target?.options?.find((candidate) => candidate.name === option)?.id
    if (target === undefined || optionId === undefined) {
      throw new Error(`the project board has no option "${option}" of a field "${name}"`)
    }
    return { name, option, fieldId: target.id, optionId }
  })
  const data = await graphql(ITEMS_QUERY, issue)
  const found = field(field(data, 'repository'), 'issue')
  const nodes = field(field(found, 'projectItems'), 'nodes')
  const item = (Array.isArray(nodes) ? nodes : []).find((node) => field(field(node, 'project'), 'id') === board.id)
  const itemId =
    item === undefined
      ? String(
          field(
            field(
              field(
                await graphql(ADD_MUTATION, { input: { projectId: board.id, contentId: field(found, 'id') } }),
                'addProjectV2ItemById',
              ),
              'item',
            ),
            'id',
          ),
        )
      : String(field(item, 'id'))
  const values = field(field(item, 'fieldValues'), 'nodes')
  const current = new Set(
    (Array.isArray(values) ? values : []).map(
      (value) => `${String(field(field(value, 'field'), 'id'))}:${String(field(value, 'optionId'))}`,
    ),
  )
  for (const { fieldId, optionId } of targets) {
    if (!current.has(`${fieldId}:${optionId}`)) {
      await graphql(SET_MUTATION, {
        input: { projectId: board.id, itemId, fieldId, value: { singleSelectOptionId: optionId } },
      })
    }
  }
  return targets.map(({ name, option }) => `${name}: ${option}`).join(', ')
}

function boardFrom(project: unknown): Board {
  const nodes = field(field(project, 'fields'), 'nodes')
  const fields = new Map<string, BoardField>()
  for (const node of Array.isArray(nodes) ? nodes : []) {
    const options = field(node, 'options')
    fields.set(String(field(node, 'name')), {
      id: String(field(node, 'id')),
      options: Array.isArray(options)
        ? options.map((option) => ({ id: String(field(option, 'id')), name: String(field(option, 'name')) }))
        : undefined,
    })
  }
  return { id: String(field(project, 'id')), fields }
}
