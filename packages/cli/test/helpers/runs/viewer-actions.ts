import { createServer } from 'node:http'
import { join } from 'node:path'
import { jsonlTelemetry } from '@bernard/telemetry/jsonl'
import { createApi } from '@bernard/viewer/server/api'
import { loadConfig } from '#cli/config.ts'
import type { CreateRunHost } from '#cli/runners/run-host.ts'
import { viewerActions } from '#cli/viewer/actions.ts'
import type { CliProject } from '#cli-test/helpers/projects/cli-project.ts'
import { branchRecordReads, branchRecords } from '#cli-test/helpers/records/branch-records.ts'
import { createJsonlTelemetry } from '#cli-test/helpers/records/telemetry.ts'
import { checkoutHost } from './run-sessions.ts'

export async function actionsOn(
  project: Pick<CliProject, 'cwd'>,
  { createRunHost, now }: { createRunHost?: CreateRunHost; now?: () => number } = {},
) {
  return viewerActions(await loadConfig(join(project.cwd, '.factory')), {
    cwd: project.cwd,
    env: {},
    adapterEnvs: [],
    createRecords: branchRecords,
    createTelemetry: createJsonlTelemetry,
    createRecordReads: branchRecordReads,
    createRunner: () => {
      throw new Error('the viewer starts no runner of its own')
    },
    createTracker: async () => undefined,
    findStranded: async () => [],
    checkRunner: async () => {},
    createRunHost:
      createRunHost ??
      (async (_, options) => checkoutHost(project.cwd, { bernard: options.bernard, env: options.env })),
    ...(now !== undefined && { now }),
    log: () => {},
    warn: () => {},
    bernard: ['unused'],
    user: 'Alice',
    isRefusal: (error): error is Error => error instanceof Error,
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
