import { parseJson } from '@bernard/contracts/json'
import { z } from 'zod'
import { coder } from './cli.ts'

export interface ListedWorkspace {
  template: string | undefined
  status: string
  outdated: boolean
  agent: { status: string; lifecycle: string } | undefined
}

const Listed = z.array(
  z.object({
    name: z.string(),
    template_name: z.string().optional(),
    outdated: z.boolean().default(false),
    latest_build: z.object({
      status: z.string(),
      resources: z
        .array(z.object({ agents: z.array(z.object({ status: z.string(), lifecycle_state: z.string() })).optional() }))
        .optional(),
    }),
  }),
)

export async function listed(env: Record<string, string | undefined>): Promise<Map<string, ListedWorkspace>> {
  const answer = await coder(['list', '--output', 'json'], { env })
  const all = parseJson(Listed, { text: answer.stdout || '[]', file: 'the answer of coder list' })
  return new Map(
    all.map(({ name, template_name, outdated, latest_build }) => {
      const agent = (latest_build.resources ?? []).flatMap((resource) => resource.agents ?? [])[0]
      return [
        name,
        {
          template: template_name,
          status: latest_build.status,
          outdated,
          agent: agent === undefined ? undefined : { status: agent.status, lifecycle: agent.lifecycle_state },
        },
      ]
    }),
  )
}
