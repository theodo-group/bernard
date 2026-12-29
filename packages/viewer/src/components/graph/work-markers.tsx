import { Tooltip } from '@heroui/react'
import { useFormat, useNow } from '#viewer/src/format.ts'
import { type Work, workLabel } from '#viewer/src/run/work.ts'

export function WorkMarkers({ work }: { work: Work[] }) {
  const now = useNow(work.length > 0)
  const format = useFormat()
  if (work.length === 0) {
    return null
  }
  return (
    <span className="ms-1.5 flex items-center gap-1.5">
      {work.map((piece) => (
        <Tooltip delay={150} key={piece.id}>
          <Tooltip.Trigger className="pointer-events-auto">
            <span className="font-mono text-muted text-xs">◌ {piece.kind}</span>
          </Tooltip.Trigger>
          <Tooltip.Content>{workLabel(piece, { now, format })}</Tooltip.Content>
        </Tooltip>
      ))}
    </span>
  )
}
