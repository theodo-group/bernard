import { z } from 'zod'

/** A pipeline machine, as the orchestrator draws it, and its XState definition. */
const MachineSchema = z.object({
  mermaid: z.string(),
  definition: z.unknown(),
  lanes: z.record(z.string(), z.array(z.string())).optional(),
})

/** The pipeline's machines: the feature's, and each graph of the ticket machine, by the graph's name. */
export const MachinesSchema = z.object({ feature: MachineSchema, tickets: z.record(z.string(), MachineSchema) })
export type Machines = z.output<typeof MachinesSchema>
