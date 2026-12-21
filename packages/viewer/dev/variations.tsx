import { Component, type ComponentType, lazy, type ReactNode, Suspense, useSyncExternalStore } from 'react'

interface Variation {
  subject: string
  name: string
}

const FILE = /^\.\/variations\/([^/]+)\/([^/]+)\.tsx$/

function variationOf(path: string): Variation | undefined {
  const [, subject, name] = FILE.exec(path) ?? []
  return subject === undefined || name === undefined ? undefined : { subject, name }
}

export const CURRENT = 'actuel'

const VARIATIONS = Object.keys(import.meta.glob('./variations/*/*.tsx')).flatMap((path) => variationOf(path) ?? [])

export const SUBJECTS = [...new Set(VARIATIONS.map(({ subject }) => subject))].map((subject) => ({
  subject,
  names: [CURRENT, ...VARIATIONS.filter((one) => one.subject === subject).map(({ name }) => name)],
}))

const key = (subject: string) => `variation:${subject}`
const listeners = new Set<() => void>()

function subscribe(listener: () => void) {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

export function usePicked(subject: string): string {
  const stored = useSyncExternalStore(subscribe, () => localStorage.getItem(key(subject)))
  return SUBJECTS.find((one) => one.subject === subject)?.names.find((name) => name === stored) ?? CURRENT
}

export function pick({ subject, name }: Variation) {
  localStorage.setItem(key(subject), name)
  for (const listener of listeners) {
    listener()
  }
}

class Guard extends Component<{ name: string; children: ReactNode }, { error?: string }> {
  override state: { error?: string } = {}
  static getDerivedStateFromError(error: unknown) {
    return { error: String(error) }
  }
  override render() {
    return this.state.error === undefined ? (
      this.props.children
    ) : (
      <pre className="whitespace-pre-wrap rounded-lg bg-default p-3 font-mono text-danger text-xs">
        {`${this.props.name} : ${this.state.error}`}
      </pre>
    )
  }
}

/**
 * `Current`, or in development the variation of it picked in the dev bar: each `variations/<subject>/<name>.tsx`
 * default-exports a component taking the same props. The build holds `Current` alone.
 */
export function varied<Props extends object>(subject: string, Current: ComponentType<Props>): ComponentType<Props> {
  if (!import.meta.env.DEV) {
    return Current
  }
  const files = import.meta.glob<{ default: ComponentType<Props> }>('./variations/*/*.tsx')
  const variations = new Map(
    Object.entries(files).flatMap(([path, load]) => {
      const variation = variationOf(path)
      return variation?.subject === subject ? [[variation.name, lazy<ComponentType<Props>>(load)] as const] : []
    }),
  )
  return function Varied(props: Props) {
    const name = usePicked(subject)
    const Variation = variations.get(name)
    return Variation === undefined ? (
      <Current {...props} />
    ) : (
      <Guard key={name} name={name}>
        <Suspense>
          <Variation {...props} />
        </Suspense>
      </Guard>
    )
  }
}
