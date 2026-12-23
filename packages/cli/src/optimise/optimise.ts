import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { type FeatureName, TicketId } from '@bernard/contracts/ids'
import type { TicketRef } from '@bernard/orchestrator/ticket/ticket-ref'
import type { CreateRecordReads } from '#cli/records/port.ts'
import { digest } from './digest.ts'

const TICKET_ID = TicketId.parse('01')
const TICKET_SLUG = 'analyse-the-records'
const TICKET_GRAPH = 'optimise'
const TICKET_TITLE = 'Analyse the records and improve the overlay'

export async function scope(options: {
  cwd: string
  feature: FeatureName
  featuresFolder: string
  createRecordReads: CreateRecordReads
  env: Record<string, string | undefined>
}): Promise<FeatureName[]> {
  const { features } = await digest({
    cwd: options.cwd,
    createRecordReads: options.createRecordReads,
    env: options.env,
  })
  const folder = join(options.cwd, options.featuresFolder, options.feature)
  mkdirSync(folder, { recursive: true })
  const listed =
    features.length === 0
      ? 'No feature to analyse: the records hold nothing new.'
      : features.map((feature) => `- \`${options.featuresFolder}/${feature}/\``).join('\n')
  writeFileSync(
    join(folder, 'plan.md'),
    `# Plan: analyse the records of the merged features\n\nThe features this run will analyse, merged and not yet analysed:\n\n${listed}\n`,
  )
  return features
}

export function tickets(options: { cwd: string; feature: FeatureName; featuresFolder: string }): TicketRef[] {
  const folder = join(options.cwd, options.featuresFolder, options.feature, 'tickets')
  mkdirSync(folder, { recursive: true })
  writeFileSync(
    join(folder, `${TICKET_ID}-${TICKET_SLUG}.md`),
    `# ${TICKET_ID} - ${TICKET_TITLE}\n\n## Goal\n\nRemove the root causes of the failures in the records of the features the plan lists.\n\n## Scope\n\nThe features listed in \`${options.featuresFolder}/${options.feature}/plan.md\`, through the \`optimise\` segment.\n\n## Acceptance criteria\n\n1. Each analysed feature holds an \`optimise.json\`.\n2. The overlay changes only under \`.factory/\`.\n`,
  )
  return [{ id: TICKET_ID, title: TICKET_TITLE, dependsOn: [], graph: TICKET_GRAPH }]
}
