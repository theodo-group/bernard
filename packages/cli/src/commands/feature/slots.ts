import { join, resolve } from 'node:path'
import type { Cli } from '#cli/commands/line/cli.ts'
import { usage } from '#cli/commands/line/usage.ts'
import { loadConfig } from '#cli/config.ts'
import { slotDetail, slotList, slotRows } from '#cli/overlay/slots.ts'

export async function runSlots({ cwd }: Cli, slot: string | undefined) {
  const rows = slotRows(await loadConfig(join(resolve(cwd), '.factory')))
  if (slot === undefined) {
    console.log(slotList(rows))
    return
  }
  const row = rows.find(({ path }) => path === slot)
  if (row === undefined) {
    return usage(`no slot is named "${slot}": ${rows.map(({ path }) => path).join(', ')}`)
  }
  console.log(slotDetail(row))
}
