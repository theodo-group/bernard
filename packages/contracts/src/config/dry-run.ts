import { z } from 'zod'

export const DryRunSchema = z
  .strictObject({
    command: z.string().min(1).default('echo "dry run: simulating a session of 60 s" && sleep 60'),
  })
  .prefault({})
