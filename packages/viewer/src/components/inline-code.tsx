import type { ReactNode } from 'react'

export function InlineCode({ children }: { children?: ReactNode }) {
  return <code className="rounded-md bg-default px-1.5 py-0.5 font-mono text-[0.9em] text-foreground">{children}</code>
}
