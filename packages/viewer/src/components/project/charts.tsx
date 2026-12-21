import { Card, ToggleButton, ToggleButtonGroup } from '@heroui/react'
import type { ComponentType, ReactNode } from 'react'

/** A card of the dashboard: a title, what it shows, and the chart. */
export function ChartCard({
  title,
  subtitle,
  action,
  children,
  className = '',
}: {
  title: string
  subtitle?: string
  action?: ReactNode
  children: ReactNode
  className?: string
}) {
  return (
    <Card aria-label={title} className={`gap-4 ${className}`} role="region">
      <Card.Header className="flex-row flex-wrap items-start gap-3">
        <div className="flex min-w-0 flex-col gap-0.5">
          <Card.Title>{title}</Card.Title>
          {subtitle && <Card.Description>{subtitle}</Card.Description>}
        </div>
        {action && <div className="ms-auto">{action}</div>}
      </Card.Header>
      <Card.Content>{children}</Card.Content>
    </Card>
  )
}

/** A key figure: a label, the value large and in its colour, a line that qualifies it, and a small chart. */
export function KpiCard({
  label,
  icon: Icon,
  value,
  tone = 'text-foreground',
  detail,
  children,
}: {
  label: string
  icon: ComponentType<{ className?: string }>
  value: ReactNode
  tone?: string
  detail?: ReactNode
  children?: ReactNode
}) {
  return (
    <Card className="gap-1">
      <dt className="flex items-center gap-1.5 text-muted text-xs">
        <Icon aria-hidden className="size-3.5" />
        {label}
      </dt>
      <dd className={`font-semibold text-3xl tabular-nums leading-tight tracking-tight ${tone}`}>{value}</dd>
      {detail && <dd className="mt-2 text-muted text-xs">{detail}</dd>}
      {children && <dd className="mt-auto pt-2">{children}</dd>}
    </Card>
  )
}

/** A share of a whole, as a thin bar. */
export function Meter({
  rate,
  bar = 'bg-accent',
  className = 'w-full',
}: {
  rate: number
  bar?: string
  className?: string
}) {
  return (
    <span aria-hidden className={`block h-1.5 overflow-hidden rounded-full bg-default ${className}`}>
      <span
        className={`progress-fill block h-full rounded-full ${bar}`}
        style={{ transform: `scaleX(${Math.min(1, Math.max(0, rate))})` }}
      />
    </span>
  )
}

/** Values compared on one scale, one labelled bar each, the largest first. */
export function BarList({
  rows,
  bar = 'bg-accent',
  empty,
}: {
  rows: { label: string; value: number; display: string }[]
  bar?: string
  empty: string
}) {
  const shown = rows.filter(({ value }) => value > 0).toSorted((a, b) => b.value - a.value)
  const max = Math.max(...shown.map(({ value }) => value))
  if (shown.length === 0) {
    return <p className="text-muted text-sm">{empty}</p>
  }
  return (
    <ul className="flex flex-col gap-2.5">
      {shown.map(({ label, value, display }) => (
        <li className="grid grid-cols-[minmax(5rem,9rem)_minmax(0,1fr)_auto] items-center gap-3 text-sm" key={label}>
          <span className="truncate font-mono text-xs">{label}</span>
          <Meter bar={bar} className="h-2.5 w-full" rate={value / max} />
          <span className="text-end tabular-nums">{display}</span>
        </li>
      ))}
    </ul>
  )
}

/** One of a few options, picked from a row of buttons: a pipeline, a unit. */
export function Picker<Id extends string>({
  label,
  options,
  selected,
  onSelect,
}: {
  label: string
  options: { id: Id; label: string }[]
  selected: Id
  onSelect: (id: Id) => void
}) {
  return (
    <ToggleButtonGroup
      aria-label={label}
      disallowEmptySelection
      onSelectionChange={(keys) => {
        const picked = options.find((option) => keys.has(option.id))
        if (picked) {
          onSelect(picked.id)
        }
      }}
      selectedKeys={[selected]}
      selectionMode="single"
      size="sm"
    >
      {options.map(({ id, label: text }, index) => (
        <ToggleButton id={id} key={id}>
          {index > 0 && <ToggleButtonGroup.Separator />}
          {text}
        </ToggleButton>
      ))}
    </ToggleButtonGroup>
  )
}

export function Columns({ rows, empty }: { rows: { label: string; value: number }[]; empty: string }) {
  const max = Math.max(0, ...rows.map(({ value }) => value))
  if (rows.length === 0) {
    return <p className="text-muted text-sm">{empty}</p>
  }
  return (
    <ul className="flex h-40 items-end gap-2 overflow-x-auto">
      {rows.map(({ label, value }) => (
        <li className="flex h-full min-w-10 flex-1 flex-col items-center justify-end gap-1 text-xs" key={label}>
          <span className="tabular-nums">{value}</span>
          <span
            aria-hidden
            className="w-full rounded-t bg-accent"
            style={{ height: `${max === 0 ? 0 : (value / max) * 100}%` }}
          />
          <span className="whitespace-nowrap font-mono text-muted">{label}</span>
        </li>
      ))}
    </ul>
  )
}
