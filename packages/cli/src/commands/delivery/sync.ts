import { text } from 'node:stream/consumers'
import { editContext } from '@bernard/harness-claude-code/sync-hook'
import { RenderError } from '@bernard/render/render'
import type { Cli } from '#cli/commands/line/cli.ts'
import { usage } from '#cli/commands/line/usage.ts'
import { ConfigError } from '#cli/config.ts'
import { syncOnEdit } from '#cli/sync/hook.ts'
import { SyncBusyError } from '#cli/sync/lock.ts'
import { OutdatedFactoryError, pendingUpgrade, SyncConflictError, sync } from '#cli/sync/sync.ts'

export function isSyncRefusal(error: unknown): error is Error {
  return (
    error instanceof RenderError ||
    error instanceof ConfigError ||
    error instanceof SyncConflictError ||
    error instanceof OutdatedFactoryError ||
    error instanceof SyncBusyError
  )
}

export async function runSync(cli: Cli) {
  const { values, cwd } = cli
  if (values.hook) {
    await runSyncHook(cli)
    return
  }
  const report = await sync({ cwd, check: values.check }).catch((error: unknown) => {
    if (isSyncRefusal(error)) {
      noticeUpgrade(pendingUpgrade(cwd))
    }
    throw error
  })
  noticeUpgrade(report.upgrade)
  for (const warning of report.warnings) {
    console.warn(`warning: ${warning}`)
  }
  if (values.check) {
    if (report.problems.length > 0) {
      for (const problem of report.problems) {
        console.error(`✗ ${problem}`)
      }
      console.error('Run `bernard sync` and commit the result. Generated files are never edited by hand.')
      process.exit(1)
    }
    console.log('✓ generated files are up to date')
  } else {
    console.log(
      `✓ ${report.written.length} file(s) in sync${report.deleted.length ? `, ${report.deleted.length} removed` : ''}`,
    )
  }
}

function noticeUpgrade(upgrade: string | undefined) {
  if (upgrade !== undefined) {
    console.warn(upgrade)
  }
}

async function runSyncHook({ values, cwd }: Cli) {
  if (values.check) {
    usage('bernard sync takes --check or --hook, not both')
  }
  try {
    const report = await syncOnEdit({ cwd, payload: await text(process.stdin) })
    if (report !== undefined) {
      const synced = `✓ .factory/ edited: ${report.written.length} file(s) in sync`
      console.log(report.upgrade === undefined ? synced : editContext(`${synced}\n${report.upgrade}`))
    }
  } catch (error) {
    if (!isSyncRefusal(error)) {
      throw error
    }
    // Exit 2 is how a PostToolUse hook hands its stderr to the session, which then fixes the overlay.
    console.error(`✗ bernard sync: ${error.message}`)
    noticeUpgrade(pendingUpgrade(cwd))
    process.exit(2)
  }
}
