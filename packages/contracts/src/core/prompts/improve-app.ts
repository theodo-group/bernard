import { z } from 'zod'
import type { CoreContext } from '#contracts/core/slots.ts'
import { definePrompt } from '#contracts/prompt/prompt.ts'

export const improveApp = definePrompt(
  z.strictObject({}),
  (_params, { slots }: CoreContext) => `Read the app code the ticket lists, and make the small improvements worth it.

- Make the smallest change that fixes what you found, and keep every other behaviour.
- A changed behaviour has a test that fails without the change, in a new test file: the existing ones belong to other tickets.

## What is worth a change

${slots.hygiene.rules.app}

${slots.hygiene.reading}

**The checks:**

${slots.checks.command}`,
)
