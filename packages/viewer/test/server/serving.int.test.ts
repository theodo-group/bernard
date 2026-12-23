import { mkdirSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { join } from 'node:path'
import type { Telemetry } from '@bernard/telemetry/telemetry'
import { describe, expect, it, onTestFinished } from 'vitest'
import { createApi } from '#viewer/server/api.ts'
import { serveViewer } from '#viewer/server/serve.ts'
import { dir, getWithHost, listen, portOf, recorded, setUpViewer, telemetry } from '#viewer/test/helpers.ts'

setUpViewer()

describe('the viewer server', () => {
  it('serves the build, the page itself for the app’s routes, and nothing outside the build', async () => {
    const dist = join(dir, 'dist')
    mkdirSync(join(dist, 'assets'), { recursive: true })
    writeFileSync(join(dist, 'index.html'), '<html>viewer</html>')
    writeFileSync(join(dist, 'assets', 'app.js'), 'app')
    writeFileSync(join(dir, 'secret.txt'), 'secret')
    mkdirSync(join(dir, 'dist-other'))
    writeFileSync(join(dir, 'dist-other', 'secret.txt'), 'secret')
    const free = createServer()
    await new Promise<void>((resolve) => free.listen(0, '127.0.0.1', resolve))
    const port = portOf(free)
    await new Promise((resolve) => free.close(resolve))

    const { url, close } = await serveViewer({
      telemetry,
      actions: recorded().actions,
      warn: () => {},
      dist,
      docs: join(dir, 'docs'),
      port,
    })
    onTestFinished(close)

    expect(url).toBe(`http://localhost:${port}`)
    const app = await fetch(`http://127.0.0.1:${port}/assets/app.js`)
    expect(app.headers.get('content-type')).toBe('text/javascript; charset=utf-8')
    expect(await app.text()).toBe('app')
    expect(await (await fetch(`http://127.0.0.1:${port}/runs/x/attempts`)).text()).toBe('<html>viewer</html>')
    // `%2F` keeps `..` in the path's one segment, past URL normalization, up to the server's own check.
    expect(await (await fetch(`http://127.0.0.1:${port}/..%2Fsecret.txt`)).text()).toBe('<html>viewer</html>')
    // A folder next to the build whose name starts with the build's own.
    expect(await (await fetch(`http://127.0.0.1:${port}/..%2Fdist-other%2Fsecret.txt`)).text()).toBe(
      '<html>viewer</html>',
    )
    expect(await (await fetch(`http://127.0.0.1:${port}/api/runs`)).json()).toEqual([])
    await expect(
      serveViewer({ telemetry, actions: recorded().actions, warn: () => {}, dist, docs: join(dir, 'docs'), port }),
    ).rejects.toThrow()
  })

  it('answers the version of the factory that serves it, and no user when the server was handed none', async () => {
    const middleware = createApi(telemetry, { version: '1.2.3' })
    const url = await listen((request, response) => middleware(request, response, () => response.end('the page')))

    expect(await (await fetch(`${url}/api/factory`)).json()).toEqual({ version: '1.2.3' })
  })

  it('answers the name of the person who serves it', async () => {
    const middleware = createApi(telemetry, { version: '1.2.3', user: 'Alice' })
    const url = await listen((request, response) => middleware(request, response, () => response.end('the page')))

    expect(await (await fetch(`${url}/api/factory`)).json()).toEqual({ version: '1.2.3', user: 'Alice' })
  })

  it('serves the documentation site under /docs/, and its 404 page for a path it does not have', async () => {
    const dist = join(dir, 'dist')
    const docs = join(dir, 'docs')
    mkdirSync(dist)
    mkdirSync(join(docs, 'docs'), { recursive: true })
    writeFileSync(join(dist, 'index.html'), '<html>viewer</html>')
    writeFileSync(join(docs, 'index.html'), '<html>home</html>')
    writeFileSync(join(docs, '404.html'), '<html>not found</html>')
    writeFileSync(join(docs, 'docs', 'overlay.html'), '<html>overlay</html>')
    writeFileSync(join(dir, 'secret.txt'), 'secret')
    const free = createServer()
    await new Promise<void>((resolve) => free.listen(0, '127.0.0.1', resolve))
    const port = portOf(free)
    await new Promise((resolve) => free.close(resolve))
    const { close } = await serveViewer({ telemetry, actions: recorded().actions, warn: () => {}, dist, docs, port })
    onTestFinished(close)
    const get = (path: string) => fetch(`http://127.0.0.1:${port}${path}`, { redirect: 'manual' })

    const bare = await get('/docs')
    expect([bare.status, bare.headers.get('location')]).toEqual([308, '/docs/'])
    expect(await (await get('/docs/')).text()).toBe('<html>home</html>')
    expect(await (await get('/docs/docs/overlay.html')).text()).toBe('<html>overlay</html>')
    const missing = await get('/docs/docs/recipes.html')
    expect([missing.status, await missing.text()]).toEqual([404, '<html>not found</html>'])
    const outside = await get('/docs/..%2Fsecret.txt')
    expect([outside.status, await outside.text()]).toEqual([404, '<html>not found</html>'])
    expect(await (await get('/docs-other')).text()).toBe('<html>viewer</html>')
  })

  it('tells what to run when the documentation site is not built', async () => {
    const dist = join(dir, 'dist')
    mkdirSync(dist)
    writeFileSync(join(dist, 'index.html'), '<html>viewer</html>')
    const free = createServer()
    await new Promise<void>((resolve) => free.listen(0, '127.0.0.1', resolve))
    const port = portOf(free)
    await new Promise((resolve) => free.close(resolve))
    const { close } = await serveViewer({
      telemetry,
      actions: recorded().actions,
      warn: () => {},
      dist,
      docs: join(dir, 'docs'),
      port,
    })
    onTestFinished(close)

    const response = await fetch(`http://127.0.0.1:${port}/docs/`)

    expect(response.status).toBe(404)
    expect(await response.text()).toContain('run `pnpm build`')
  })

  it('answers only a request that names the viewer’s own host', async () => {
    const dist = join(dir, 'dist')
    mkdirSync(dist)
    writeFileSync(join(dist, 'index.html'), '<html>viewer</html>')
    const free = createServer()
    await new Promise<void>((resolve) => free.listen(0, '127.0.0.1', resolve))
    const port = portOf(free)
    await new Promise((resolve) => free.close(resolve))
    const { close } = await serveViewer({
      telemetry,
      actions: recorded().actions,
      warn: () => {},
      dist,
      docs: join(dir, 'docs'),
      port,
    })
    onTestFinished(close)

    expect(await getWithHost(port, `localhost:${port}`)).toBe(200)
    expect(await getWithHost(port, `127.0.0.1:${port}`)).toBe(200)
    expect(await getWithHost(port, `attacker.example:${port}`)).toBe(403)
    expect(await getWithHost(port, 'localhost')).toBe(403)
  })

  it('tells the viewer that a run could not be read, and nothing of why', async () => {
    const broken: Telemetry = { ...telemetry, snapshots: () => Promise.reject(new Error(`EACCES: ${dir}/runs`)) }
    const warnings: string[] = []
    const middleware = createApi(broken, { warn: (line) => warnings.push(line) })
    const url = await listen((request, response) => middleware(request, response, () => response.end()))

    const response = await fetch(`${url}/api/runs/20261028-090000/snapshots`)

    expect(response.status).toBe(500)
    expect(await response.json()).toEqual({ error: 'the run could not be read' })
    expect(warnings).toEqual([`GET /api/runs/20261028-090000/snapshots failed: Error: EACCES: ${dir}/runs`])
  })
})
