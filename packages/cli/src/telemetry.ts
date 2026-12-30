import { join, resolve } from 'node:path'
import type { FactoryConfig } from '@bernard/contracts/config'
import { readEnv } from '@bernard/contracts/env'
import type { FeatureName } from '@bernard/contracts/ids'
import type { RunIdentity } from '@bernard/contracts/record/run-identity'
import { OTEL_ENV, otlpTracer, withSpans } from '@bernard/telemetry/otlp'
import { type SpanBuilder, spanBuilder } from '@bernard/telemetry/spans/spans'
import type { RunWriter, Telemetry } from '@bernard/telemetry/telemetry'
import { FACTORY_VERSION } from './package.ts'

/**
 * The folder of the project's runs, from its root: the one its telemetry names, or `runs/` in the scratch folder,
 * which `bernard init` git-ignores, since a session's output can quote secrets.
 */
export const runsDir = (config: FactoryConfig, root: string): string =>
  resolve(root, config.adapters.telemetry.dir ?? join(config.paths.scratch, 'runs'))

export function progressLogOf(
  config: FactoryConfig,
  { root, feature }: { root: string; feature: FeatureName },
): string {
  return join(runsDir(config, root), feature, 'progress.log')
}

/** Builds the telemetry adapter the project's config names (IDR telemetry-and-viewer): the entry point wires it, so no code here imports an adapter. */
export type CreateTelemetry = (config: FactoryConfig, root: string) => Telemetry

/**
 * Where the run's spans go, from the standard OTel variables (IDR telemetry-and-viewer): the traces endpoint as it is, or
 * `/v1/traces` under the general one. Unset, empty or blank means no export.
 */
function otlpEndpoint(env: Record<string, string | undefined>): string | undefined {
  const { tracesEndpoint, endpoint } = readEnv(OTEL_ENV, env)
  const traces = tracesEndpoint?.trim()
  if (traces !== undefined && traces !== '') {
    return traces
  }
  const base = endpoint?.trim()
  if (base === undefined || base === '') {
    return undefined
  }
  return `${base.replace(/\/+$/, '')}/v1/traces`
}

/**
 * The run's writer: the telemetry adapter's, and, when the OTel variables name an endpoint, the same writer pushing
 * its trace as spans beside the JSONL (IDR telemetry-and-viewer). The builder comes back with it, for the signals and the crash that
 * end what is still open. A failed setup leaves the run writing its JSONL alone.
 */
export async function startRunWriter(
  config: FactoryConfig,
  {
    root,
    env,
    say,
    identity,
    createTelemetry,
  }: {
    root: string
    env: Record<string, string | undefined>
    say: (message: string) => void
    identity: RunIdentity
    createTelemetry: CreateTelemetry
  },
): Promise<{ writer: RunWriter; builder?: SpanBuilder }> {
  const writer = createTelemetry(config, root).start(identity)
  const url = otlpEndpoint(env)
  if (url === undefined) {
    return { writer }
  }
  let said = false
  const sayOnce = (message: string) => {
    if (!said) {
      said = true
      say(message)
    }
  }
  try {
    const { tracer, shutdown } = await otlpTracer(url, {
      env,
      version: FACTORY_VERSION,
      refused: (error) => sayOnce(`the run's spans are not exported: the backend refused them: ${String(error)}`),
    })
    const builder = spanBuilder(tracer, { run: writer.run, identity })
    return { writer: withSpans(writer, { builder, shutdown, say: sayOnce }), builder }
  } catch (error) {
    say(`the run's spans are not exported: the exporter was not set up: ${String(error)}`)
    return { writer }
  }
}
