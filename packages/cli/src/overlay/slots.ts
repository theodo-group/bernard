import type { FactoryConfig } from '@bernard/contracts/config'
import { forEachDeclaredStep } from '@bernard/contracts/config/config-checks'
import { CORE_SLOT_DESCRIPTIONS } from '@bernard/contracts/core/slots/descriptions'
import { promptOfCall } from '@bernard/contracts/pipeline/call-params'
import { isLivePrompt, isSubagent, type Prompt, toPrompt } from '@bernard/contracts/prompt/prompt'
import { type SlotView, slotViews } from '@bernard/contracts/prompt/slots'
import { type CallStep, isAgent, isCall, isInteractive } from '@bernard/contracts/step/step'
import { decisionThresholdPath, promptContext, slotsOf } from './prompts.ts'

type ReaderKind = 'step' | 'subagent' | 'skill'

interface Reader {
  kind: ReaderKind
  name: string
  prompt: Prompt
}

export interface SlotRow extends SlotView {
  /** What to put there, or undefined for a slot of the project's own. */
  description: string | undefined
  /** The names of what reads it in this config, by kind, each once. */
  readBy: Record<ReaderKind, string[]>
}

const subagentReaders = (subagents: readonly unknown[] = []): Reader[] =>
  subagents.filter(isSubagent).map(({ name, prompt }) => ({ kind: 'subagent', name, prompt }))

const calledReaders = (config: FactoryConfig, { segment, params }: CallStep): Reader[] =>
  Object.entries(config.segments[segment]?.steps ?? {}).flatMap(([name, step]) => {
    const prompt = isAgent(step) ? promptOfCall(step, params) : undefined
    return isLivePrompt(prompt) ? [{ kind: 'step', name, prompt }] : []
  })

function readersOf(config: FactoryConfig): Reader[] {
  const readers: Reader[] = []
  forEachDeclaredStep(config, ({ name, step }) => {
    if ((isAgent(step) || isInteractive(step)) && isLivePrompt(step.prompt)) {
      readers.push({ kind: 'step', name, prompt: step.prompt }, ...subagentReaders(step.subagents))
    } else if (isCall(step)) {
      readers.push(...calledReaders(config, step))
    }
  })
  for (const [name, { prompt, subagents }] of Object.entries(config.skills)) {
    readers.push({ kind: 'skill', name, prompt: toPrompt(prompt) }, ...subagentReaders(subagents))
  }
  return readers
}

function slotsReadBy(config: FactoryConfig, prompt: Prompt): Set<string> {
  const read = new Set<string>()
  prompt.text(promptContext(config, (path) => read.add(path)))
  return read
}

function agentStepNames(config: FactoryConfig): string[] {
  const names: string[] = []
  forEachDeclaredStep(config, ({ name, step }) => {
    if (isAgent(step)) {
      names.push(name)
    }
  })
  return names
}

const descriptionOf = (path: string): string | undefined =>
  Object.entries(CORE_SLOT_DESCRIPTIONS).find(([known]) => known === path)?.[1]

/** Each slot, with the prompts of the config that read it: it writes each prompt's text, and notes what it reads. */
export function slotRows(config: FactoryConfig): SlotRow[] {
  const { ctx, values, declaration } = slotsOf(config)
  const reads = readersOf(config).map(({ kind, name, prompt }) => ({ kind, name, slots: slotsReadBy(config, prompt) }))
  const launched = agentStepNames(config).map((name) => ({
    kind: 'step' as const,
    name,
    slots: new Set([decisionThresholdPath]),
  }))
  const namesOf = (path: string, kind: ReaderKind) => [
    ...new Set(
      [...reads, ...launched].filter((read) => read.kind === kind && read.slots.has(path)).map(({ name }) => name),
    ),
  ]
  return slotViews(declaration, { values, ctx }).map((view) => ({
    ...view,
    description: descriptionOf(view.path),
    readBy: {
      step: namesOf(view.path, 'step'),
      subagent: namesOf(view.path, 'subagent'),
      skill: namesOf(view.path, 'skill'),
    },
  }))
}

const EXCERPT = 90

function excerpt(text: string): string {
  const [first = '', ...rest] = text.split('\n')
  if (first.length <= EXCERPT) {
    return rest.length > 0 ? `${first}…` : first
  }
  return `${first.slice(0, first.lastIndexOf(' ', EXCERPT))}…`
}

function readByLine({ step, subagent, skill }: SlotRow['readBy']): string {
  const kinds: [string, string[]][] = [
    ['steps', step],
    ['subagents', subagent],
    ['skills', skill],
  ]
  const named = kinds.filter(([, names]) => names.length > 0).map(([kind, names]) => `${kind} ${names.join(', ')}`)
  return `Read by: ${named.length === 0 ? 'no prompt of this config' : named.join('; ')}`
}

const heading = ({ path, filled }: SlotRow) => `${path} (${filled ? 'yours' : 'default'})`

const about = (row: SlotRow) => [...(row.description === undefined ? [] : [row.description]), readByLine(row.readBy)]

export function slotList(rows: SlotRow[]): string {
  return rows
    .map((row) =>
      [heading(row), ...[...about(row), `Text: ${excerpt(row.text)}`].map((line) => `  ${line}`)].join('\n'),
    )
    .join('\n\n')
}

export function slotDetail(row: SlotRow): string {
  const byDefault = row.byDefault ?? 'none: the project must fill it.'
  return [
    [heading(row), ...about(row)].join('\n'),
    ...(row.filled ? [`Yours:\n\n${row.text}`] : []),
    `Default:\n\n${byDefault}`,
  ].join('\n\n')
}
