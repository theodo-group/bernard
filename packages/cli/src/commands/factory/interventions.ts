import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { EXPORT_FORMATS, type ProjectFilters, TREND_PERIODS } from '@bernard/viewer/shared/project'
import type { Cli } from '#cli/commands/line/cli.ts'
import type { Values } from '#cli/commands/line/command-line.ts'
import { usage } from '#cli/commands/line/usage.ts'
import { loadConfig } from '#cli/config.ts'
import { exportInterventions } from '#cli/project-page/intervention-export.ts'
import { projectPage } from '#cli/project-page/project-page.ts'

const DAY = /^\d{4}-\d{2}-\d{2}$/

function choiceOf<Choice extends string>(
  given: string | undefined,
  { flag, choices, fallback }: { flag: string; choices: readonly Choice[]; fallback: Choice },
): Choice {
  if (given === undefined) {
    return fallback
  }
  return (
    choices.find((choice) => choice === given) ??
    usage(`bernard interventions export --${flag} is one of ${choices.join(', ')}: ${given}`)
  )
}

function dayOf(given: string | undefined, flag: string): string | undefined {
  if (given !== undefined && !DAY.test(given)) {
    usage(`bernard interventions export --${flag} is a day, YYYY-MM-DD: ${given}`)
  }
  return given
}

function filtersOf(values: Values): ProjectFilters {
  const from = dayOf(values.from, 'from')
  const to = dayOf(values.to, 'to')
  return {
    ...(from !== undefined && { from }),
    ...(to !== undefined && { to }),
    ...(values.feature !== undefined && { features: values.feature }),
    ...(values.step !== undefined && { steps: values.step }),
  }
}

export async function runInterventionsExport({ values, cwd, wiring }: Cli) {
  const filters = filtersOf(values)
  const format = choiceOf(values.format, { flag: 'format', choices: EXPORT_FORMATS, fallback: 'csv' })
  const by = choiceOf(values.by, { flag: 'by', choices: TREND_PERIODS, fallback: 'month' })
  const config = await loadConfig(join(cwd, '.factory'))
  const readProject = projectPage(config, { cwd, createRecordReads: wiring.createRecordReads, env: process.env })
  const text = await exportInterventions(readProject)(filters, { format, by, reading: 'export' })
  if (values.output === undefined) {
    process.stdout.write(text)
    return
  }
  writeFileSync(values.output, text)
  console.log(`✓ ${values.output} written`)
}
