import { createReadStream, existsSync, statSync } from 'node:fs'
import { createServer, type ServerResponse } from 'node:http'
import { extname, join, resolve, sep } from 'node:path'
import type { Telemetry } from '@bernard/telemetry/telemetry'
import type { Actions } from '#viewer/shared/actions.ts'
import type { ExportInterventions, ReadProject } from '#viewer/shared/project.ts'
import { createApi, type Middleware } from './api.ts'

const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
}

/** Where the documentation site is mounted, next to the viewer (IDR packaging-and-process). */
const DOCS = '/docs'

/** A URL's path, decoded; a malformed one is the page itself. */
function decoded(path: string): string {
  try {
    return decodeURIComponent(path)
  } catch {
    return '/'
  }
}

/** The file of `dir` a URL's path names, or undefined when it names none or a file outside `dir`. */
function fileIn(dir: string, path: string): string | undefined {
  const asked = resolve(dir, `.${path}`)
  if (!asked.startsWith(dir + sep) && asked !== dir) {
    return undefined
  }
  const file = existsSync(asked) && statSync(asked).isDirectory() ? join(asked, 'index.html') : asked
  return existsSync(file) && statSync(file).isFile() ? file : undefined
}

function send(response: ServerResponse, { status, file }: { status: number; file: string }) {
  response.writeHead(status, { 'content-type': TYPES[extname(file)] ?? 'application/octet-stream' })
  createReadStream(file).pipe(response)
}

/**
 * Serves the documentation site built in `docs` under /docs/, its 404 page for a path it does not have. Requests
 * outside /docs go to `next`.
 */
function serveDocs(docs: string): Middleware {
  const notFound = join(docs, '404.html')
  // biome-ignore lint/complexity/useMaxParams: Connect fixes this signature
  return (request, response, next) => {
    const path = decoded(new URL(request.url ?? '/', 'http://localhost').pathname)
    if (path === DOCS) {
      response.writeHead(308, { location: `${DOCS}/` })
      response.end()
    } else if (!path.startsWith(`${DOCS}/`)) {
      next()
    } else if (!existsSync(notFound)) {
      response.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' })
      response.end(`no documentation site built in ${docs}: run \`pnpm build\` in the factory's repo`)
    } else {
      const file = fileIn(docs, path.slice(DOCS.length))
      if (file) {
        send(response, { status: 200, file })
      } else {
        send(response, { status: 404, file: notFound })
      }
    }
  }
}

/**
 * Serves the built viewer in `dist`, the documentation site in `docs` under /docs/, and the viewer's API on
 * `telemetry`, driving runs with `actions` and answering the project page with `readProject` and its export with `exportInterventions`, on localhost only. `user` is the person who serves it. Resolves with the viewer's URL once it listens.
 */
export function serveViewer(options: {
  telemetry: Telemetry
  actions?: Actions | undefined
  readProject?: ReadProject | undefined
  exportInterventions?: ExportInterventions | undefined
  dist: string
  docs: string
  version?: string | undefined
  user?: string | undefined
  port: number
  warn: (line: string) => void
}): Promise<{ url: string; close: () => void }> {
  const { dist, port } = options
  const api = createApi(options.telemetry, {
    actions: options.actions,
    readProject: options.readProject,
    exportInterventions: options.exportInterventions,
    version: options.version,
    user: options.user,
    warn: options.warn,
  })
  const docs = serveDocs(options.docs)
  // Warning: the runs hold every attempt's output. A page whose domain rebinds to 127.0.0.1 shares the viewer's origin,
  // so only a request that names the viewer's own host is answered.
  const hosts = new Set([`localhost:${port}`, `127.0.0.1:${port}`])
  const server = createServer((request, response) => {
    if (!hosts.has(request.headers.host ?? '')) {
      response.writeHead(403, { 'content-type': 'text/plain; charset=utf-8' })
      response.end('the viewer answers on localhost only')
      return
    }
    api(request, response, () =>
      docs(request, response, () => {
        // A file of the build, or the page itself for the routes the SPA handles.
        const path = decoded(new URL(request.url ?? '/', 'http://localhost').pathname)
        send(response, { status: 200, file: fileIn(dist, path) ?? join(dist, 'index.html') })
      }),
    )
  })
  return new Promise((resolveUrl, reject) => {
    server.once('error', reject)
    server.listen(port, '127.0.0.1', () =>
      resolveUrl({
        url: `http://localhost:${port}`,
        close: () => {
          server.closeAllConnections()
          server.close()
        },
      }),
    )
  })
}
