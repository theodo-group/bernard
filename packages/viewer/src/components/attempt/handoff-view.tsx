import { Chip, Disclosure, Label, Switch, tableVariants } from '@heroui/react'
import { useId, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { type HandoffContainer, type HandoffNode, handoffTree, isContainer } from './handoff-tree.ts'

const table = tableVariants({ variant: 'secondary' })

/** What a step handed off to the next ones, as `handoff.json` in the ticket's record holds it (IDR handoffs-and-review). */
export function HandoffView({ handoff }: { handoff: Record<string, unknown> }) {
  const { t } = useTranslation()
  const [raw, setRaw] = useState(false)
  const shown = useId()
  return (
    <div className="flex flex-col gap-3">
      <Switch aria-controls={shown} className="self-end" isSelected={raw} onChange={setRaw} size="sm">
        <Switch.Content>
          <Switch.Control>
            <Switch.Thumb />
          </Switch.Control>
          <Label>{t('attempt.handoff.raw')}</Label>
        </Switch.Content>
      </Switch>
      <section aria-label={raw ? t('attempt.handoff.rawRegion') : t('attempt.handoff.region')} id={shown}>
        {raw ? (
          <pre className={`${CARD} whitespace-pre-wrap font-mono text-xs leading-relaxed`}>
            {JSON.stringify(handoff, null, 2)}
          </pre>
        ) : (
          <FieldCards node={handoffTree(handoff)} />
        )}
      </section>
    </div>
  )
}

const CARD = 'rounded-xl border border-separator bg-surface p-4'

const isCompact = (node: HandoffNode) => !isContainer(node) && node.kind !== 'text'

function FieldCards({ node }: { node: HandoffNode }) {
  const { t } = useTranslation()
  if (node.kind !== 'fields') {
    return <Node label={t('attempt.handoff.region')} node={node} />
  }
  return (
    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
      {node.fields.map(({ key, node: value }) => (
        <div className={`${CARD} flex flex-col gap-3 ${isCompact(value) ? '' : 'sm:col-span-2'}`} key={key}>
          <h3 className="flex items-center gap-2 font-medium text-[11px] text-muted uppercase tracking-wider">
            {key}
            {(value.kind === 'table' || value.kind === 'list') && <Count size={value.size} />}
          </h3>
          <div className="text-sm">
            <Node label={key} node={value} />
          </div>
        </div>
      ))}
    </div>
  )
}

function Count({ size }: { size: number }) {
  const { t } = useTranslation()
  return (
    <Chip size="sm" variant="soft">
      {size}
      <span className="sr-only"> {t('attempt.handoff.itemNoun', { count: size })}</span>
    </Chip>
  )
}

function Node({ node, label }: { node: HandoffNode; label: string }) {
  return isContainer(node) && node.folded ? <Folded label={label} node={node} /> : <Content label={label} node={node} />
}

function Folded({ node, label }: { node: HandoffContainer; label: string }) {
  const { t } = useTranslation()
  const size =
    node.kind === 'fields'
      ? t('attempt.handoff.fields', { count: node.size })
      : t('attempt.handoff.items', { count: node.size })
  return (
    <Disclosure>
      <Disclosure.Trigger
        aria-label={t('attempt.handoff.folded', { label, size })}
        className="flex items-center gap-1 rounded text-foreground text-sm underline decoration-dotted underline-offset-4"
      >
        <Disclosure.Indicator className="size-3.5" />
        {size}
      </Disclosure.Trigger>
      <Disclosure.Content>
        <Disclosure.Body className="pt-2">
          <Content label={label} node={node} />
        </Disclosure.Body>
      </Disclosure.Content>
    </Disclosure>
  )
}

function Content({ node, label }: { node: HandoffNode; label: string }) {
  const { t } = useTranslation()
  switch (node.kind) {
    case 'fields':
      return (
        <dl className="grid grid-cols-[max-content_minmax(0,1fr)] gap-x-6 text-sm">
          {node.fields.map(({ key, node: value }) => (
            <div
              className="col-span-2 grid grid-cols-subgrid items-baseline border-separator border-t py-2 first:border-t-0 first:pt-0 last:pb-0"
              key={key}
            >
              <dt className="font-mono text-muted text-xs">{key}</dt>
              <dd>
                <Node label={key} node={value} />
              </dd>
            </div>
          ))}
        </dl>
      )
    case 'table':
      return (
        <div className={table.base()}>
          <div className={table.scrollContainer()}>
            <table className={table.content()}>
              <caption className="sr-only">{label}</caption>
              <thead className={table.header()}>
                <tr>
                  {node.columns.map((column) => (
                    <th className={`${table.column()} font-mono`} key={column} scope="col">
                      {column}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className={table.body()}>
                {node.rows.map((row, index) => (
                  // The rows never reorder: their position is a stable key.
                  <tr className={table.row()} key={index}>
                    {row.map((cell, column) => (
                      <td className={`${table.cell()} align-top`} key={node.columns[column]}>
                        <Node
                          label={t('attempt.handoff.row', { column: node.columns[column], row: index + 1 })}
                          node={cell}
                        />
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )
    case 'list':
      return (
        <ul className="list-disc ps-4">
          {node.items.map((item, index) => (
            // The items never reorder: their position is a stable key.
            <li key={index}>
              <Node label={t('attempt.handoff.item', { label, index: index + 1 })} node={item} />
            </li>
          ))}
        </ul>
      )
    case 'text':
      return <p className="whitespace-pre-wrap">{node.text}</p>
    case 'flag':
      return (
        <Chip className="gap-1" color={node.value ? 'success' : 'danger'} size="sm" variant="soft">
          <span aria-hidden="true">{node.value ? '🟢' : '🔴'}</span>
          {node.value ? t('attempt.handoff.yes') : t('attempt.handoff.no')}
        </Chip>
      )
    case 'value':
      return <span className="break-words">{node.text}</span>
    case 'link':
      return (
        <a className="break-all underline underline-offset-4" href={node.url} rel="noopener" target="_blank">
          {node.url}
        </a>
      )
    case 'empty':
      return <span className="text-muted italic">{t('attempt.handoff.none')}</span>
  }
}
