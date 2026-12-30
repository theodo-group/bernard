import { Card } from '@heroui/react'
import { Link } from '@tanstack/react-router'
import { useTranslation } from 'react-i18next'
import { answerOf, type PlacedDecision, questionOf } from '#viewer/src/run/decisions/decisions.ts'

const SHOWN = 3

export function DecisionsCard({ decisions }: { decisions: PlacedDecision[] }) {
  const { t } = useTranslation()
  if (decisions.length === 0) {
    return (
      <Card>
        <Card.Header>
          <Card.Title>{t('decisions.title')}</Card.Title>
        </Card.Header>
        <Card.Content>
          <p className="text-muted text-sm italic">{t('decisions.noneInRun')}</p>
        </Card.Content>
      </Card>
    )
  }
  return (
    <Card className="relative transition-colors hover:bg-surface-hover">
      <Card.Header>
        <Card.Title>
          {/* Unusual: the link's ::after covers the card, so the whole tile opens the panel with one link to tab to. */}
          <Link
            className="after:absolute after:inset-0 after:rounded-[inherit] focus-visible:outline-none focus-visible:after:outline-2 focus-visible:after:outline-focus"
            resetScroll={false}
            search={(previous) => ({ ...previous, decisions: true })}
            to="."
          >
            {t('decisions.title')}
          </Link>
        </Card.Title>
      </Card.Header>
      <Card.Content>
        <ul className="flex flex-col gap-2 text-sm wrap-anywhere">
          {decisions.slice(0, SHOWN).map((placed, index) => (
            // The decisions keep the order the run took them in.
            <li className="flex flex-col" key={index}>
              <span className="line-clamp-2 text-muted text-xs">{questionOf(placed, t)}</span>
              <span className="line-clamp-2 font-medium">{answerOf(placed, t)}</span>
            </li>
          ))}
          {decisions.length > SHOWN && <li className="text-muted">…</li>}
        </ul>
      </Card.Content>
    </Card>
  )
}
