import { ArrowLeft } from '@gravity-ui/icons'
import { buttonVariants } from '@heroui/react'
import { Link } from '@tanstack/react-router'
import { useId } from 'react'
import { STATUS } from '#viewer/src/components/status.tsx'
import { type Attempt, attemptKey } from '#viewer/src/run/derive.ts'
import { attemptHref } from './attempt.tsx'

export function InputHandoffs({ attempts, onOpen }: { attempts: Attempt[]; onOpen: () => void }) {
  const label = useId()
  return (
    <nav aria-labelledby={label} className="flex flex-wrap items-center gap-2">
      <span className="text-muted text-sm" id={label}>
        {attempts.length > 1 ? 'Handoffs d’entrée' : 'Handoff d’entrée'}
      </span>
      {attempts.map((attempt) => {
        const { symbol, label: status } = STATUS[attempt.status]
        const name = `${attempt.step} #${attempt.attempt}`
        return (
          <Link
            {...attemptHref(attempt, 'handoff')}
            aria-label={`Ouvrir le handoff d’entrée : ${name}, ${status}`}
            className={buttonVariants({ variant: 'secondary', size: 'sm', className: 'font-mono' })}
            key={attemptKey(attempt)}
            onClick={onOpen}
            resetScroll={false}
          >
            <ArrowLeft aria-hidden="true" />
            <span aria-hidden="true">{symbol}</span>
            {name}
          </Link>
        )
      })}
    </nav>
  )
}
