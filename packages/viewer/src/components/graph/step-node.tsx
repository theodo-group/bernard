import type { StepKind } from '@bernard/contracts/step/step'
import { Person, Sparkles, Terminal } from '@gravity-ui/icons'
import { Link, Tooltip } from '@heroui/react'
import type { TFunction } from 'i18next'
import { type ComponentType, Fragment, type ReactNode, type SVGProps } from 'react'
import { useTranslation } from 'react-i18next'
import { AttemptDot, attemptHref } from '#viewer/src/components/attempt/attempt.tsx'
import { Peek, type Peeking } from '#viewer/src/components/bernard/peek.tsx'
import { DecisionsCounter } from '#viewer/src/components/decisions/counter.tsx'
import { STATUS } from '#viewer/src/components/status.tsx'
import type { Tone } from '#viewer/src/components/tone.ts'
import type { PlacedDecision } from '#viewer/src/run/decisions/decisions.ts'
import { type Attempt, attemptKey } from '#viewer/src/run/derive.ts'
import type { Work } from '#viewer/src/run/work.ts'
import { WorkMarkers } from './work-markers.tsx'

type Icon = ComponentType<SVGProps<SVGSVGElement> & { 'aria-label'?: string }>

const KINDS = {
  ai: {
    Icon: Sparkles,
    labelKey: 'feature.graph.kinds.ai.label',
    descriptionKey: 'feature.graph.kinds.ai.description',
  },
  command: {
    Icon: Terminal,
    labelKey: 'feature.graph.kinds.command.label',
    descriptionKey: 'feature.graph.kinds.command.description',
  },
  human: {
    Icon: Person,
    labelKey: 'feature.graph.kinds.human.label',
    descriptionKey: 'feature.graph.kinds.human.description',
  },
} as const satisfies Record<StepKind, { Icon: Icon; labelKey: string; descriptionKey: string }>

function KindIcon({ kind }: { kind: StepKind }) {
  const { t } = useTranslation()
  const { Icon, labelKey, descriptionKey } = KINDS[kind]
  const label = t(labelKey)
  return (
    <Tooltip delay={150}>
      <Tooltip.Trigger className="pointer-events-auto">
        <Icon aria-label={label} className="size-3.5 text-muted" />
      </Tooltip.Trigger>
      <Tooltip.Content>
        <span className="font-medium">{label}</span> {t(descriptionKey)}
      </Tooltip.Content>
    </Tooltip>
  )
}

interface StepNodeProps {
  name: string
  attempts: Attempt[]
  decisions: PlacedDecision[]
  /** The actor is in this step now. */
  current: boolean
  standing?: 'live' | 'left'
  kind: StepKind
  /** A detour: a step only failures or gates lead to. */
  detour?: boolean
  work?: Work[] | undefined
}

function StepTitle({ name, kind }: { name: string; kind: StepKind }) {
  return (
    <div className="flex items-center gap-1.5 font-medium text-sm">
      <KindIcon kind={kind} />
      <span className={kind === 'command' ? 'font-mono' : ''}>{name}</span>
    </div>
  )
}

function AttemptDots({ attempts }: { attempts: Attempt[] }) {
  return attempts.map((attempt, index) => (
    <Fragment key={attemptKey(attempt)}>
      {index > 0 && attempts[index - 1]?.run !== attempt.run && (
        <span aria-hidden className="text-muted text-sm">
          ↻
        </span>
      )}
      <AttemptDot attempt={attempt} />
    </Fragment>
  ))
}

function attemptLabel({ name, last, count }: { name: string; last: Attempt; count: number }, t: TFunction) {
  const fields = { step: name, attempt: last.attempt, status: t(STATUS[last.status].labelKey) }
  return count > 1 ? t('feature.graph.attempts', { ...fields, count }) : t('feature.graph.attempt', fields)
}

/** A step of a lane: its attempts with the subagents each launched, and how many decisions it took. */
export function StepNode({ name, attempts, decisions, current, standing = 'live', kind, detour, work }: StepNodeProps) {
  const { t } = useTranslation()
  const touched = current || attempts.length > 0 || decisions.length > 0
  const last = attempts.at(-1)
  const look = CURRENT[standing]
  const tone: Tone | undefined = current ? look.tone : last && STATUS[last.status].tone
  return (
    <div
      className={[
        'relative flex min-w-30 flex-col overflow-hidden rounded-xl border px-3 pt-2.5 pb-2.5',
        'before:absolute before:inset-y-0 before:left-0 before:w-[3px]',
        tone ? STRIPE[tone] : '',
        current ? look.frame : 'border-separator',
        touched ? 'bg-surface' : 'border-dashed bg-transparent text-muted',
        detour ? 'border-dashed' : '',
        last ? 'hover:bg-default/50' : '',
        last && !current ? 'hover:border-border' : '',
      ].join(' ')}
    >
      {last && (
        <Link
          aria-label={attemptLabel({ name, last, count: attempts.length }, t)}
          className="absolute inset-0 size-auto rounded-xl focus-visible:outline-2 focus-visible:outline-accent focus-visible:-outline-offset-2"
          href={attemptHref(last)}
        />
      )}
      <div className="pointer-events-none relative flex flex-col gap-2">
        <StepTitle kind={kind} name={name} />
        {current && <Peek className="mx-5 mt-1.5 -mb-0.5 h-6 w-10" mood={look.mood} />}
        <div className="flex min-h-5 flex-wrap items-center gap-1">
          <AttemptDots attempts={attempts} />
          <DecisionsCounter decisions={decisions} />
          <WorkMarkers work={work ?? []} />
        </div>
      </div>
    </div>
  )
}

export function ParallelNode({
  name,
  current,
  standing = 'live',
  work,
  children,
}: {
  name: string
  current: boolean
  standing?: 'live' | 'left'
  work?: Work[] | undefined
  children: ReactNode
}) {
  return (
    <div
      className={`flex flex-col gap-1.5 rounded-xl border px-2 pt-1.5 pb-2 ${current ? CURRENT[standing].frame : 'border-separator'}`}
      data-parallel={name}
    >
      <div className="flex items-center font-medium text-muted text-xs">
        {name}
        <WorkMarkers work={work ?? []} />
      </div>
      <div className="flex items-stretch gap-1.5" data-lanes={name}>
        {children}
      </div>
    </div>
  )
}

const CURRENT: Record<'live' | 'left', { mood: Peeking; tone: Tone; frame: string }> = {
  live: { mood: 'fired-up', tone: 'accent', frame: 'border-accent bg-accent/5 ring-2 ring-accent/25' },
  left: { mood: 'asleep', tone: 'default', frame: 'border-border bg-default/30 ring-2 ring-border' },
}

/** A step's last result, as a stripe down its left edge. */
const STRIPE: Record<Tone, string> = {
  default: 'before:bg-border',
  accent: 'before:bg-accent',
  success: 'before:bg-success',
  warning: 'before:bg-warning',
  danger: 'before:bg-danger',
}
