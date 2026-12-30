import { Tooltip } from '@heroui/react'
import { Fragment } from 'react'
import { useTranslation } from 'react-i18next'
import { useFormat } from '#viewer/src/format.ts'
import { spentMs, type Work, workResult, workTimes } from '#viewer/src/run/work.ts'

const totalMs = (work: Work[], now: number) => work.reduce((sum, piece) => sum + spentMs(piece, now), 0)

export function WorkTotal(props: {
  around: { before: Work[]; after: Work[] }
  now: number
  side?: 'before' | 'after'
}) {
  const { durationOfMs } = useFormat()
  const { around, now, side } = props
  const detail = side === undefined ? around : { before: [], after: [], [side]: around[side] }
  const pieces = [...detail.before, ...detail.after]
  if (pieces.length === 0) {
    return null
  }
  return (
    <Tooltip delay={150}>
      <Tooltip.Trigger className="cursor-help whitespace-nowrap">
        {durationOfMs(totalMs(pieces, now))} <span className="text-muted">ⓘ</span>
      </Tooltip.Trigger>
      <Tooltip.Content className="max-w-md">
        <WorkDetail now={now} {...detail} />
      </Tooltip.Content>
    </Tooltip>
  )
}

function WorkDetail(props: { before: Work[]; after: Work[]; now: number }) {
  const format = useFormat()
  const { t } = useTranslation()
  const sides = [
    { label: t('common.work.before'), pieces: props.before },
    { label: t('common.work.after'), pieces: props.after },
  ].filter((side) => side.pieces.length > 0)
  return (
    <div className="grid grid-cols-[auto_auto_auto_auto] gap-x-3 gap-y-0.5 font-mono text-xs">
      {sides.map((side) =>
        side.pieces.map((piece, index) => (
          <Fragment key={piece.id}>
            <span className="text-muted">{index === 0 ? side.label : ''}</span>
            <span>{piece.kind}</span>
            <span className="tabular-nums">{workTimes(piece, { now: props.now, format, t })}</span>
            <WorkResult piece={piece} />
          </Fragment>
        )),
      )}
    </div>
  )
}

function WorkResult({ piece }: { piece: Work }) {
  const { t } = useTranslation()
  const { label, ko } = workResult(piece, t)
  return <span className={ko ? 'text-danger' : 'text-success'}>{label}</span>
}
