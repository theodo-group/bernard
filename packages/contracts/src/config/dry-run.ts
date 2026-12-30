import { z } from 'zod'

const SIMULATED_SESSION = `seconds="\${DRY_RUN_SECONDS:-60}"; echo "dry run: simulating a session of $seconds s"; exec sleep "$seconds"`

export const DryRunSchema = z.strictObject({ command: z.string().min(1).default(SIMULATED_SESSION) }).prefault({})
