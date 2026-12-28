import { createServer as createHttpServer, type IncomingMessage, type Server } from 'node:http'

export interface HttpRequest {
  params: Record<string, string>
  query: URLSearchParams
  body: unknown
}

export interface HttpResponse {
  status: number
  body?: unknown
}

export interface Route {
  method: 'GET' | 'POST'
  /** A path whose `:name` segments become params, e.g. `/employees/:id`. */
  path: string
  handle: (request: HttpRequest) => Promise<HttpResponse>
}

export const json = (status: number, body?: unknown): HttpResponse => ({ status, body })
export const badRequest = (error: string): HttpResponse => json(400, { error })
export const notFound = (error = 'not found'): HttpResponse => json(404, { error })

/** A JSON API over the routes: unknown paths answer 404, malformed bodies 400. */
export function serve(routes: Route[]): Server {
  return createHttpServer(async (incoming, outgoing) => {
    const url = new URL(incoming.url ?? '/', 'http://localhost')
    const response = await dispatch(routes, { incoming, url }).catch((error: unknown) => {
      console.error(error)
      return json(500, { error: 'internal error' })
    })
    outgoing.writeHead(response.status, { 'content-type': 'application/json' })
    outgoing.end(response.body === undefined ? undefined : JSON.stringify(response.body))
  })
}

async function dispatch(
  routes: Route[],
  { incoming, url }: { incoming: IncomingMessage; url: URL },
): Promise<HttpResponse> {
  for (const route of routes) {
    if (route.method !== incoming.method) {
      continue
    }
    let params: Record<string, string> | undefined
    try {
      params = matchPath(route.path, url.pathname)
    } catch {
      return badRequest('the path is not valid percent-encoding')
    }
    if (params === undefined) {
      continue
    }
    let body: unknown
    try {
      body = await readJson(incoming)
    } catch {
      return badRequest('the body is not valid JSON')
    }
    return route.handle({ params, query: url.searchParams, body })
  }
  return notFound()
}

function matchPath(pattern: string, pathname: string): Record<string, string> | undefined {
  const expected = pattern.split('/')
  const actual = pathname.split('/')
  if (expected.length !== actual.length) {
    return undefined
  }
  const params: Record<string, string> = {}
  for (const [index, segment] of expected.entries()) {
    const value = actual[index] ?? ''
    if (segment.startsWith(':')) {
      params[segment.slice(1)] = decodeURIComponent(value)
    } else if (segment !== value) {
      return undefined
    }
  }
  return params
}

async function readJson(incoming: IncomingMessage): Promise<unknown> {
  const chunks: Buffer[] = []
  for await (const chunk of incoming) {
    chunks.push(Buffer.from(chunk))
  }
  const text = Buffer.concat(chunks).toString('utf8')
  return text === '' ? undefined : JSON.parse(text)
}
