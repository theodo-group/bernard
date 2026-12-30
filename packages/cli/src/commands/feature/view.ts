import type { Cli } from '#cli/commands/line/cli.ts'
import { usage } from '#cli/commands/line/usage.ts'
import { DOCS_DIR, VIEWER_BUILD, VIEWER_DIR } from '#cli/package.ts'
import { askPasting } from '#cli/terminal/paste.ts'
import { interactive } from '#cli/terminal/pick.ts'
import { view } from '#cli/viewer/view.ts'

export async function runView({ values, cwd, wiring }: Cli) {
  const port = Number(values.port ?? 4321)
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    usage('--port must be a port number, from 1 to 65535')
  }
  const served = await view({
    cwd,
    port,
    dist: VIEWER_DIR,
    viewerBuild: VIEWER_BUILD,
    docs: DOCS_DIR,
    env: process.env,
    adapterEnvs: wiring.adapterEnvs,
    createRunner: wiring.createRunner,
    createRecords: wiring.createRecords,
    createTelemetry: wiring.createTelemetry,
    createRecordReads: wiring.createRecordReads,
    findStranded: wiring.findStranded,
    createTracker: wiring.createTracker,
    checkRunner: wiring.checkRunner,
    mirrorRuns: wiring.mirrorRuns,
    findRunArchive: wiring.findRunArchive,
    createRunHost: wiring.createRunHost,
    createWorkspaceSlots: wiring.createWorkspaceSlots,
    bernard: [process.execPath, ...process.execArgv, process.argv[1] ?? ''],
    prompt: interactive() ? askPasting : undefined,
    isRefusal: wiring.isRefusal,
    log: (line: string) => console.log(line),
    warn: (line: string) => console.error(`✗ ${line}`),
  })
  console.log(`✓ Bernard's viewer on ${served.url}, following ${served.location}`)
  const closeWith = (code: number) => () => {
    served.close()
    process.exit(code)
  }
  process.once('SIGINT', closeWith(130))
  process.once('SIGHUP', closeWith(129))
}
