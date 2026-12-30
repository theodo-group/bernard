const ATTEMPT_TABS = ['log', 'handoff', 'decisions'] as const
export type AttemptTab = (typeof ATTEMPT_TABS)[number]

export function asAttemptTab(value: unknown): AttemptTab {
  return ATTEMPT_TABS.find((tab) => tab === value) ?? 'log'
}

export function tabSearch(tab: AttemptTab): AttemptTab | undefined {
  return tab === 'log' ? undefined : tab
}
