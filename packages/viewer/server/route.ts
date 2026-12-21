import type { IncomingMessage, ServerResponse } from 'node:http'

export type Params = Record<string, string>
export type Call = { params: Params; response: ServerResponse; url: URL; request: IncomingMessage }
type Handle = (call: Call) => unknown
export type Route = [method: 'GET' | 'POST', pattern: string, handle: Handle]

/** The URL's segments after `/api/` when they match `pattern`, its `:name` segments as parameters. */
export function match(segments: string[], pattern: string): Params | undefined {
  const parts = pattern.split('/')
  if (parts.length !== segments.length) {
    return undefined
  }
  const params: Params = {}
  for (const [index, part] of parts.entries()) {
    const segment = segments[index] ?? ''
    if (part.startsWith(':')) {
      params[part.slice(1)] = segment
    } else if (part !== segment) {
      return undefined
    }
  }
  return params
}

export class BadRequest extends Error {}
