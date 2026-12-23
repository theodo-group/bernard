import { FeatureName } from '@bernard/contracts/ids'
import type { RunIdentity } from '@bernard/contracts/record/run-identity'

export function aRunIdentity(override: Partial<RunIdentity> = {}): RunIdentity {
  return {
    feature: FeatureName.parse('invoices'),
    command: 'run',
    pid: 1,
    startedAt: '2026-11-01T10:00:00.000Z',
    ...override,
  }
}
