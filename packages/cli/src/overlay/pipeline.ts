import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { DEFAULT_BRANCH_TEMPLATES } from '@bernard/contracts/config/branch-naming'
import { DEFAULT_PIPELINE_NAME, PipelineSchema, withSegments } from '@bernard/contracts/pipeline/pipeline'
import { describePipelines, HUMAN_EVENTS } from '@bernard/orchestrator/graph/describe'
import { eventDocCell } from '#cli/answers/command-line-event.ts'
import { ConfigError, loadConfig } from '#cli/config.ts'

export interface PipelineOptions {
  /** The project root, holding `.factory/`. */
  cwd: string
  /** Draw the core's default pipeline instead of the project's. */
  useDefault?: boolean
  /** Draw only this pipeline of the project's. */
  pipeline?: string
  /** Write the page there instead of returning it. */
  out?: string
  /** With `out`: compare instead of writing. */
  check?: boolean
  /** Markdown that opens the page, under its introduction. */
  drawing?: string
}

export interface PipelineReport {
  page: string
  /** With `check`: whether `out` already holds this page. */
  upToDate?: boolean
}

/** Renders the project's pipelines, each under its name, as its XState machines define it, into a Markdown page of Mermaid diagrams. */
export async function pipelinePage({
  cwd,
  useDefault = false,
  pipeline: only,
  out,
  check = false,
  drawing,
}: PipelineOptions): Promise<PipelineReport> {
  const { pipelines, branches } = useDefault
    ? { pipelines: { [DEFAULT_PIPELINE_NAME]: PipelineSchema.parse({}) }, branches: DEFAULT_BRANCH_TEMPLATES }
    : await projectPipelines(cwd, only)
  const page = `${describePipelines(pipelines, { drawing, branches })}${eventsSection()}`
  if (!out) {
    return { page }
  }

  const path = resolve(cwd, out)
  if (check) {
    return { page, upToDate: existsSync(path) && readFileSync(path, 'utf8') === page }
  }
  mkdirSync(dirname(path), { recursive: true })
  writeFileSync(path, page)
  return { page }
}

/** The project's pipelines, with the segments of its config; only `only` when given. */
async function projectPipelines(cwd: string, only: string | undefined) {
  const config = await loadConfig(join(resolve(cwd), '.factory'))
  const names = Object.keys(config.pipelines)
  if (only !== undefined && !names.includes(only)) {
    throw new ConfigError(
      `"${only}" is not a declared pipeline: the declared pipelines are ${names.map((n) => `"${n}"`).join(', ')}`,
    )
  }
  const pipelines = Object.fromEntries(
    Object.entries(config.pipelines)
      .filter(([name]) => only === undefined || name === only)
      .map(([name, definition]) => [name, withSegments(definition, config.segments)]),
  )
  return { pipelines, branches: config.branches }
}

/** The events a human sends, with the words the command line sends each one with. */
function eventsSection(): string {
  const rows = HUMAN_EVENTS.map(({ type, sentWhen }) => {
    const cell = eventDocCell(type)
    return `| \`${type}\` | ${sentWhen} |${cell === '' ? ' ' : ` ${cell} `}|`
  })
  return `## Events

A human sends an event with \`bernard resume <slug>\`, adding \`-t <id>\` for a ticket's; a run that stalls prints the command that fits. While a process of the checkout drives the feature:

- a gate's answer, \`gate.approved\`, \`gate.changesRequested\` or \`pr.merged\`, or a \`retry\` goes to the feature's inbox, which that process takes within a tick;
- \`block\` and \`fresh\`, which have commands of their own below, are refused;
- any other event waits for the run to stall.

${['| Event | Sent when | From the command line |', '|---|---|---|', ...rows].join('\n')}
`
}
