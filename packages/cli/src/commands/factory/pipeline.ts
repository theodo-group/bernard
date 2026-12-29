import type { Cli } from '#cli/commands/line/cli.ts'
import { usage } from '#cli/commands/line/usage.ts'
import { pipelinePage } from '#cli/overlay/pipeline.ts'

export async function runPipeline({ values, cwd }: Cli) {
  const { out } = values
  if (values.default && values.pipeline !== undefined) {
    usage('bernard pipeline takes --default or --pipeline, not both')
  }
  const report = await pipelinePage({
    cwd,
    useDefault: values.default,
    ...(values.pipeline !== undefined && { pipeline: values.pipeline }),
    check: values.check,
    ...(out && { out }),
  })
  if (!out) {
    process.stdout.write(report.page)
  } else if (values.check) {
    if (!report.upToDate) {
      console.error(`✗ ${out} is out of date: run \`bernard pipeline --out ${out}\``)
      process.exit(1)
    }
    console.log(`✓ ${out} is up to date`)
  } else {
    console.log(`✓ pipeline drawn in ${out}`)
  }
}
