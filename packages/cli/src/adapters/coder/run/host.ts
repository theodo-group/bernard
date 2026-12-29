import { RecordError } from '#cli/records/records.ts'
import type { RunHost, RunHostOptions } from '#cli/runners/run-host.ts'
import type { RunnerEvent } from '#cli/runners/runner.ts'
import { tmuxRunHost } from '#cli/runners/tmux-run-host.ts'
import { waitForAgent } from '../agent.ts'
import type { CoderSettings } from '../runner.ts'
import { ensureWorkspace, workspaces } from '../workspace.ts'
import { workspaceName } from '../workspace-name.ts'
import { coderRunShell } from './shell.ts'

function said(say: (line: string) => void) {
  return (event: RunnerEvent) => {
    if (event.type === 'environment') {
      const error = event.action === 'queue' ? undefined : event.error
      say(`workspace ${event.where}: ${event.action}${error === undefined ? '' : `, ${error}`}`)
    } else if (event.type === 'warning') {
      say(event.message)
    }
  }
}

export async function coderRunHost(
  settings: Pick<CoderSettings, 'template' | 'repo' | 'local'> & { callTimeout?: number },
  { purpose, root, feature, baseBranch, naming, env: given, say }: RunHostOptions,
): Promise<RunHost> {
  // Warning: on a local server, a direct connection from macOS into the Docker containers stalls coder ssh for
  // tens of seconds before it connects; the server's relay, on the same machine, does not.
  const env = settings.local ? { ...given, CODER_DISABLE_DIRECT_CONNECTIONS: 'true' } : given
  const name = workspaceName(feature)
  const emit = said(say)
  const fatal = () => undefined
  if (purpose === 'follow') {
    if ((await workspaces(env)).get(name)?.status !== 'running') {
      throw new RecordError(
        `feature ${feature} has no running workspace ${name}: \`bernard run ${feature}\` starts one`,
      )
    }
  } else {
    await ensureWorkspace(
      { name, branches: { branch: naming.featureBranch(feature), base: baseBranch, withDb: false }, update: false },
      { template: settings.template, repo: settings.repo, emit, root, env, log: () => undefined, onFatal: fatal },
    )
    await waitForAgent(name, { emit, onFatal: fatal, env })
  }
  return tmuxRunHost({
    where: `workspace ${name}`,
    shell: coderRunShell({ env, name, callTimeout: settings.callTimeout }),
    bernard: ['bernard'],
    bin: ['.factory/node_modules/.bin'],
  })
}
