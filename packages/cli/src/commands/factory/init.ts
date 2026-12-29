import { basename, resolve } from 'node:path'
import { HarnessName } from '@bernard/contracts/config'
import type { Cli } from '#cli/commands/line/cli.ts'
import { usage } from '#cli/commands/line/usage.ts'
import { init } from '#cli/overlay/init.ts'
import { FORGES } from '#cli/package.ts'
import { enter, interactive, pick } from '#cli/terminal/pick.ts'

export async function runInit({ values, cwd }: Cli) {
  const harness = HarnessName.safeParse(
    values.harness ??
      (interactive()
        ? await pick(
            'Harness',
            HarnessName.options.map((name) => ({ value: name, label: name })),
          )
        : undefined),
  )
  const forgeName =
    values.forge ??
    (interactive()
      ? await pick(
          'Forge',
          FORGES.map((name) => ({ value: name, label: name })),
        )
      : undefined)
  const forge = FORGES.find((name) => name === forgeName)
  const name =
    values.name ?? (interactive() ? await enter('Project name', { defaultValue: basename(resolve(cwd)) }) : undefined)
  if (!harness.success || !forge || !name) {
    usage(`bernard init needs --harness ${HarnessName.options.join(', ')}, --forge ${FORGES.join(', ')}, and --name`)
  }
  const report = await init({ cwd, harness: harness.data, forge, name })
  const ignored = report.ignored.length > 0 ? `, ${report.ignored.join(' and ')} added to .gitignore` : ''
  console.log(`✓ .factory/ written${ignored}`)
  if (report.maintenance.state === 'written') {
    console.log(`✓ ${report.maintenance.path} written: it runs the maintenance pipeline every day`)
    console.log(`  It needs these secrets in the repository: ${report.maintenance.secrets.join(', ')}`)
  } else if (report.maintenance.state === 'kept') {
    console.log(`${report.maintenance.path} exists already: left as it is`)
  }
  console.log('Fill the slots of .factory/slots.ts, then run `bernard sync`.')
}
