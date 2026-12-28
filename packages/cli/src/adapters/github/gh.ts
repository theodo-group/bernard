import { parseJson } from '@bernard/contracts/json'
import { z } from 'zod'
import type { ForgeContext } from '#cli/forges/forge.ts'
import { exec } from '#cli/processes/process.ts'

const VIEWER = 'query { viewer { login } }'
const Viewer = z.object({ data: z.object({ viewer: z.object({ login: z.string() }) }) })
const APP_LOGIN = /^(.+)\[bot\]$/

export function createGh({ cwd, env }: ForgeContext) {
  const gh = (...args: string[]) => exec('gh', { args, cwd, env })
  const read = async <Schema extends z.ZodType>(schema: Schema, ...args: string[]): Promise<z.output<Schema>> => {
    const answer = await gh(...args)
    if (answer.code !== 0) {
      throw new Error(answer.stderr)
    }
    return parseJson(schema, { text: answer.stdout, file: `the answer of gh ${args.slice(0, 2).join(' ')}` })
  }
  const signedInApp = async (): Promise<string | undefined> => {
    // Warning: unlike `gh pr`, `gh api` does not take the host of the remote: a developer may be signed in to several.
    const { url } = await read(z.object({ url: z.url() }), 'repo', 'view', '--json', 'url')
    const { data } = await read(Viewer, 'api', 'graphql', '--hostname', new URL(url).host, '-f', `query=${VIEWER}`)
    return APP_LOGIN.exec(data.viewer.login)?.[1]
  }
  return { gh, read, signedInApp }
}
