import { Tooltip } from '@heroui/react'
import { Link, type ToOptions } from '@tanstack/react-router'
import type { ReactNode, SyntheticEvent } from 'react'

interface TooltipLinkProps {
  to: ToOptions & { resetScroll?: boolean }
  'aria-label': string
  className: string
  children: ReactNode
  onClick?: (event: SyntheticEvent) => void
  onPointerDown?: (event: SyntheticEvent) => void
}

// Warning: HeroUI's tooltip opens only on its own trigger, so the trigger renders the link itself.
export function TooltipLink({ to, ...props }: TooltipLinkProps) {
  return <Tooltip.Trigger<'a'> {...props} render={({ role: _role, ...link }) => <Link {...link} {...to} />} />
}
