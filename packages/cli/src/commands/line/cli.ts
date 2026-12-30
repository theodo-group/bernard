import type { EnvSpec } from '@bernard/contracts/env'
import type { CreateForge } from '#cli/forges/forge.ts'
import type { Auditor } from '#cli/maintenance/advisory.ts'
import type { CreateRecordReads, CreateRecords } from '#cli/records/port.ts'
import type { FindRunArchive } from '#cli/run/archive.ts'
import type { CreateRunHost } from '#cli/runners/run-host.ts'
import type { FindRunMirror } from '#cli/runners/run-mirror.ts'
import type { CheckRunner, CreateRunner, FindStranded } from '#cli/runners/runner.ts'
import type { CreateWorkspaceSlots } from '#cli/runners/working-copy/feature-slot.ts'
import type { CreateTelemetry } from '#cli/telemetry.ts'
import type { CreateTracker } from '#cli/trackers/tracker.ts'
import type { Values } from './command-line.ts'

interface Wiring {
  createRunner: CreateRunner
  createRecords: CreateRecords
  createTelemetry: CreateTelemetry
  createRecordReads: CreateRecordReads
  checkRunner: CheckRunner
  createRunHost: CreateRunHost
  createWorkspaceSlots: CreateWorkspaceSlots
  findStranded: FindStranded
  createTracker: CreateTracker
  createForge: CreateForge
  auditors: readonly Auditor[]
  mirrorRuns: FindRunMirror
  findRunArchive: FindRunArchive
  adapterEnvs: readonly EnvSpec[]
  isRefusal: (error: unknown) => error is Error
}

export type FeatureCommand = 'run' | 'resume'

export interface Cli {
  values: Values
  cwd: string
  cwdFlags: string[]
  wiring: Wiring
}
