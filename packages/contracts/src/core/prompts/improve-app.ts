import { z } from 'zod'
import type { CoreContext } from '#contracts/core/slots.ts'
import { definePrompt } from '#contracts/prompt/prompt.ts'

export const improveApp = definePrompt(
  z.strictObject({}),
  (_params, { slots }: CoreContext) => `Make the small improvements to the app code the ticket lists.

- Make the smallest change that fixes the finding, and keep every behaviour the ticket does not name.
- A changed behaviour has a test that fails without the change.

${slots.maintenance.ticket}

**The checks:**

${slots.checks.command}`,
)
