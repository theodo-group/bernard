import { existsSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { claudeCodeModels } from '@bernard/harness-claude-code/models'
import { changedSinceBuild } from '@bernard/viewer/build-inputs'
import { serveViewer } from '@bernard/viewer/server/serve'
import { authorOf } from '#cli/author.ts'
import { loadConfig } from '#cli/config.ts'
import { type CredentialsSetup, harnessCredentials } from '#cli/credentials/credentials.ts'
import { runSessionHarness } from '#cli/credentials/harness.ts'
import type { ViewerBuild } from '#cli/package.ts'
import { FACTORY_VERSION } from '#cli/package.ts'
import { exportInterventions } from '#cli/project-page/intervention-export.ts'
import { projectPage } from '#cli/project-page/project-page.ts'
import { type FindRunArchive, followArchive } from '#cli/run/archive.ts'
import { type FindRunMirror, followMirror } from '#cli/runners/run-mirror.ts'
import { runsDir } from '#cli/telemetry.ts'
import { type ViewerActionsOptions, viewerActions } from './actions.ts'

/** The viewer cannot be served: it or the documentation site is not built, or its port is taken. */
export class ViewError extends Error {}

/**
 * Serves the run viewer on the project's runs, read from its telemetry, and the documentation site under
 * /docs/ (IDR packaging-and-process): the ones the package ships, or that `pnpm build` built from this repo's source. The
 * viewer drives the project's runs through `actions` (IDR telemetry-and-viewer). At a terminal, it logs in to the harness first, and
 * its actions start their runs with those credentials.
 */
export async function view(
  options: {
    port: number
    dist: string
    viewerBuild: ViewerBuild
    docs: string
    prompt: CredentialsSetup['prompt']
    mirrorRuns: FindRunMirror
    findRunArchive: FindRunArchive
  } & Omit<ViewerActionsOptions, 'user' | 'closing'>,
): Promise<{ url: string; location: string; close: () => void }> {
  const root = resolve(options.cwd)
  const config = await loadConfig(join(root, '.factory'))
  for (const [what, dir] of Object.entries({ viewer: options.dist, 'documentation site': options.docs })) {
    if (!existsSync(join(dir, 'index.html'))) {
      throw new ViewError(`no ${what} built in ${dir}: run \`pnpm build\` in the factory's repo`)
    }
  }
  const stale = staleViewer(options.viewerBuild)
  if (stale !== undefined) {
    options.warn(
      `the viewer in ${options.dist} ${stale}, and may not read today's runs: run \`pnpm build\` in the factory's repo`,
    )
  }
  const harness = runSessionHarness(config)
  const credentials =
    options.prompt === undefined || harness === 'pi'
      ? {}
      : await harnessCredentials(harness, {
          prompt: options.prompt,
          env: options.env,
          say: options.log,
          checked: false,
          models: claudeCodeModels(config),
        })
  const telemetry = options.createTelemetry(config, root)
  const location = runsDir(config, root)
  const mirror = options.mirrorRuns(config.adapters.runner)
  if (mirror !== undefined) {
    followMirror(mirror, {
      config,
      root,
      env: options.env,
      into: location,
      warn: options.warn,
      say: options.log,
    })
  }
  const archive = options.findRunArchive(config.adapters.telemetry, {
    root,
    scratch: config.paths.scratch,
    into: location,
  })
  if (archive !== undefined) {
    followArchive(archive.restore, { warn: options.warn, say: options.log })
  }
  const user = await authorOf(root, options.env)
  const closing = new AbortController()
  const actions = viewerActions(config, {
    ...options,
    cwd: root,
    env: { ...options.env, ...credentials },
    user,
    closing: closing.signal,
  })
  const readProject = projectPage({ ...config, harness }, options)
  const served = serveViewer({
    telemetry,
    actions,
    readProject,
    exportInterventions: exportInterventions(readProject),
    dist: options.dist,
    docs: options.docs,
    version: FACTORY_VERSION,
    user,
    port: options.port,
    warn: options.warn,
  })
  const { url, close } = await served.catch((error: unknown) => {
    throw new ViewError(`the viewer cannot listen on port ${options.port}: ${String(error)}`)
  })
  const sources = [location, mirror?.from, archive?.from].filter((source) => source !== undefined)
  return {
    url,
    close: () => {
      closing.abort()
      close()
    },
    location: sources.join(' and '),
  }
}

function staleViewer(build: ViewerBuild): string | undefined {
  if (build.from === 'package') {
    return undefined
  }
  if (!existsSync(build.inputs.file)) {
    return 'has no record of the files it was built from'
  }
  const changed = changedSinceBuild(build.inputs)
  return changed === undefined ? undefined : `was built before ${changed} changed`
}
