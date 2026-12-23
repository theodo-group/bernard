import type { IncomingMessage, ServerResponse } from 'node:http'
import { text } from 'node:stream/consumers'
import { parseJson } from '@bernard/contracts/json'
import type { z } from 'zod'
import type { ActionResult, StopResult } from '#viewer/shared/actions.ts'
import { BadRequest } from './route.ts'

export const json = (response: ServerResponse, { status, body }: { status: number; body: unknown }) => {
  response.writeHead(status, { 'content-type': 'application/json' })
  response.end(JSON.stringify(body))
}

export async function bodyOf<Schema extends z.ZodType>(
  request: IncomingMessage,
  schema: Schema,
): Promise<z.output<Schema>> {
  try {
    return parseJson(schema, { text: await text(request), file: 'the request' })
  } catch (error) {
    throw new BadRequest(error instanceof Error ? error.message : String(error))
  }
}

export function postRefusal(request: IncomingMessage): { status: number; body: unknown } | undefined {
  // Warning: a page of another site can POST to localhost. Only the viewer's own page may drive a run.
  if (request.headers.origin !== `http://${request.headers.host}`) {
    return { status: 403, body: { error: 'only the viewer’s own page drives a run' } }
  }
  if (!(request.headers['content-type'] ?? '').startsWith('application/json')) {
    return { status: 415, body: { error: 'the request’s body must be JSON' } }
  }
  return undefined
}

export function answered(response: ServerResponse, result: ActionResult | StopResult) {
  if (!('refused' in result)) {
    return json(response, { status: 202, body: result })
  }
  const { refused, ...details } = result
  return json(response, { status: 409, body: { error: refused, ...details } })
}
