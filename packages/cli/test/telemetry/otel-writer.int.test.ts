import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { factoryConfigSchema } from '@bernard/contracts/config'
import type { RunWriter } from '@bernard/telemetry/telemetry'
import { aRunIdentity } from '@bernard/testing/run-identity'
import { tempFolder } from '@bernard/testing/temp-folder'
import { describe, expect, it, onTestFinished, vi } from 'vitest'
import { RENDERED_FOLDERS } from '#cli/overlay/targets.ts'
import { startRunWriter } from '#cli/telemetry.ts'
import { endpoint, names } from '#cli-test/helpers/fakes/otel-backend.ts'
import { createJsonlTelemetry } from '#cli-test/helpers/records/telemetry.ts'

const IDENTITY = aRunIdentity()

const configOf = () =>
  factoryConfigSchema(RENDERED_FOLDERS).parse({
    harness: 'claude-code',
    project: { name: 'Acme' },
    adapters: { forge: { type: 'github' }, runner: { type: 'local' } },
  })

describe('startRunWriter', () => {
  const traceOf = (writer: RunWriter) => readFileSync(join(writer.location, 'events.jsonl'), 'utf8')

  it('writes the JSONL alone, builds nothing and touches no signal, with no endpoint', async () => {
    const say = vi.fn()
    const handlers = () => [process.listenerCount('SIGINT'), process.listenerCount('SIGTERM')]
    const before = handlers()

    const { writer, builder } = await startRunWriter(configOf(), {
      root: tempFolder('factory-writer-'),
      env: {},
      say,
      identity: IDENTITY,
      createTelemetry: createJsonlTelemetry,
    })

    expect(builder).toBeUndefined()
    expect(say).not.toHaveBeenCalled()
    expect(handlers()).toEqual(before)
    writer.append({ kind: 'trace' }, 'a line')
    await writer.close()
    expect(traceOf(writer)).toBe('a line\n')
    expect(handlers()).toEqual(before)
  })

  it.each([
    ['unset', {}],
    ['blank', { OTEL_EXPORTER_OTLP_ENDPOINT: '  ', OTEL_EXPORTER_OTLP_TRACES_ENDPOINT: '' }],
  ])('exports nothing when the variables are %s', async (_title, env) => {
    const { builder } = await startRunWriter(configOf(), {
      root: tempFolder('factory-writer-'),
      env,
      say: vi.fn(),
      identity: IDENTITY,
      createTelemetry: createJsonlTelemetry,
    })
    expect(builder).toBeUndefined()
  })

  it('says once that a backend refuses the export, while the run goes on', async () => {
    const backend = await endpoint(onTestFinished, { status: 400 })
    const said = Promise.withResolvers<void>()
    const say = vi.fn(() => said.resolve())

    const { writer } = await startRunWriter(configOf(), {
      root: tempFolder('factory-writer-'),
      env: { OTEL_EXPORTER_OTLP_ENDPOINT: backend.url },
      say,
      identity: IDENTITY,
      createTelemetry: createJsonlTelemetry,
    })

    writer.append({ kind: 'trace' }, JSON.stringify({ at: new Date().toISOString(), type: 'run.end', status: 'done' }))
    await said.promise
    await writer.close()
    expect(say).toHaveBeenCalledOnce()
    expect(say).toHaveBeenCalledWith(expect.stringContaining("the run's spans are not exported"))
  })

  it.each([
    ['the general endpoint, trailing slashes trimmed', (url: string) => ({ OTEL_EXPORTER_OTLP_ENDPOINT: `${url}//` })],
    ['the traces endpoint, as it is', (url: string) => ({ OTEL_EXPORTER_OTLP_TRACES_ENDPOINT: `${url}/v1/traces` })],
  ])('pushes the spans to %s', async (_title, envOf) => {
    const backend = await endpoint(onTestFinished)
    const say = vi.fn()

    const { writer, builder } = await startRunWriter(configOf(), {
      root: tempFolder('factory-writer-'),
      env: envOf(backend.url),
      say,
      identity: IDENTITY,
      createTelemetry: createJsonlTelemetry,
    })

    expect(builder).toBeDefined()
    writer.append(
      { kind: 'trace' },
      JSON.stringify({ at: new Date().toISOString(), type: 'run.pipeline', harness: 'claude-code' }),
    )
    writer.append({ kind: 'trace' }, JSON.stringify({ at: new Date().toISOString(), type: 'run.end', status: 'done' }))
    await writer.close()
    expect(say).not.toHaveBeenCalled()
    expect(backend.requests.map((request) => request.url)).toEqual(['/v1/traces'])
    expect(names(backend.spans)).toEqual(new Set(['run invoices', 'feature invoices']))
    expect(traceOf(writer)).toContain('"type":"run.pipeline"')
  })
})
