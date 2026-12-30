import { createServer } from 'node:http'
import { join } from 'node:path'
import { jsonlTelemetry } from '@bernard/telemetry/jsonl'
import { createApi } from '@bernard/viewer/server/api'
import { loadConfig } from '#cli/config.ts'
import type { CreateRecordReads } from '#cli/records/port.ts'
import type { CreateRunHost } from '#cli/runners/run-host.ts'
import { viewerActions } from '#cli/viewer/actions.ts'
import type { CliProject } from '#cli-test/helpers/projects/cli-project.ts'
import { branchRecordReads, branchRecords } from '#cli-test/helpers/records/branch-records.ts'
import { createJsonlTelemetry } from '#cli-test/helpers/records/telemetry.ts'
import { createWorkspaceSlots } from '#cli-test/helpers/runs/workspace-slots.ts'
import { checkoutHost } from './run-sessions.ts'

export async function actionsOn(
  project: Pick<CliProject, 'cwd'>,
  {
    createRunHost,
    createRecordReads = branchRecordReads,
    now,
    bernard = ['unused'],
    env = {},
    closing = new AbortController().signal,
    warn = () => {},
    isRefusal = (error): error is Error => error instanceof Error,
  }: {
    createRunHost?: CreateRunHost
    createRecordReads?: CreateRecordReads
    now?: () => number
    bernard?: string[]
    env?: Record<string, string>
    closing?: AbortSignal
    warn?: (line: string) => void
    isRefusal?: (error: unknown) => error is Error
  } = {},
) {
  return viewerActions(await loadConfig(join(project.cwd, '.factory')), {
    cwd: project.cwd,
    env,
    adapterEnvs: [],
    createRecords: branchRecords,
    createTelemetry: createJsonlTelemetry,
    createRecordReads,
    createRunner: () => {
      throw new Error('the viewer starts no runner of its own')
    },
    createTracker: async () => undefined,
    findStranded: async () => [],
    createWorkspaceSlots,
    closing,
    checkRunner: async () => {},
    createRunHost:
      createRunHost ??
      (async (_, options) => checkoutHost(project.cwd, { bernard: options.bernard, env: options.env })),
    ...(now !== undefined && { now }),
    log: () => {},
    warn,
    bernard,
    user: 'Alice',
    isRefusal,
  })
}

/** The viewer's API on the project's runs, driving them through its actions, as `bernard view` serves it. */
export async function viewerOn(project: CliProject, onTestFinished: (cleanup: () => void) => void) {
  const middleware = createApi(jsonlTelemetry(join(project.cwd, 'tmp', 'factory', 'runs')), {
    actions: await actionsOn(project),
  })
  const viewer = createServer((request, response) => middleware(request, response, () => response.end()))
  await new Promise<void>((resolve) => viewer.listen(0, '127.0.0.1', resolve))
  onTestFinished(() => {
    viewer.closeAllConnections()
    viewer.close()
  })
  const address = viewer.address()
  const url = `http://127.0.0.1:${typeof address === 'object' && address !== null ? address.port : 0}`
  return {
    stop: async (feature: string): Promise<unknown> =>
      (
        await fetch(`${url}/api/stop`, {
          method: 'POST',
          headers: { origin: url, 'content-type': 'application/json' },
          body: JSON.stringify({ feature }),
        })
      ).json(),
    statuses: async (feature: string): Promise<string[]> => {
      const runs: { feature: string; status: string }[] = await (await fetch(`${url}/api/runs`)).json()
      return runs.filter((run) => run.feature === feature).map((run) => run.status)
    },
  }
}
