import { footprint } from './footprint.ts'
import type { Meter } from './meter.ts'
import { pssSmaps } from './pss-smaps.ts'
import { windowsPrivate } from './windows-private.ts'

export const METERS: readonly Meter[] = [pssSmaps, footprint, windowsPrivate]
