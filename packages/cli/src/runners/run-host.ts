import type { FactoryConfig } from '@bernard/contracts/config'
import type { BranchNaming } from '@bernard/contracts/config/branch-naming'
import type { BranchName, FeatureName } from '@bernard/contracts/ids'
import type { Holder } from '#cli/processes/lock.ts'
import type { TicketEnvironment } from '#cli/runners/runner.ts'

export interface RunSession {
  host: RunHost
  feature: FeatureName
  log: string
  lock: string
  forwarding: string
  pid: string
  exit: string
}

export const runSessionName = (feature: FeatureName) => `run-${feature}`

export interface RunStart {
  args: string[]
  forwarded: Record<string, string>
  timeoutMs?: number
  pollMs?: number
}

export type RunSessionStart =
  | { state: 'driving'; pid: number; ended: () => Promise<number> }
  | { state: 'exited'; code: number; log: string }
  | { state: 'starting'; pid: number; ended: () => Promise<number> }

export interface RunHost {
  where: TicketEnvironment
  startRun: (session: RunSession, start: RunStart) => Promise<RunSessionStart>
  attach: (session: RunSession, follow: { write: (chunk: string) => void }) => Promise<number>
  driver: (session: RunSession) => Promise<Holder | undefined>
  stop: (session: RunSession) => Promise<Holder | undefined>
}

export interface RunHostOptions {
  purpose: 'start' | 'follow'
  root: string
  feature: FeatureName
  baseBranch: BranchName | undefined
  naming: BranchNaming
  bernard: string[]
  env: Record<string, string | undefined>
  say: (line: string) => void
}

export type CreateRunHost = (config: FactoryConfig['adapters']['runner'], options: RunHostOptions) => Promise<RunHost>
