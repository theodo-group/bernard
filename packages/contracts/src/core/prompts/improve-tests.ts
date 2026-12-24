import { z } from 'zod'
import type { CoreContext } from '#contracts/core/slots.ts'
import { definePrompt } from '#contracts/prompt/prompt.ts'

export const improveTests = definePrompt(
  z.strictObject({}),
  (
    _params,
    { slots }: CoreContext,
  ) => `Read the tests the ticket lists, and make them shorter and clearer, without losing a proof.

- Remove a test or an assertion only when another one proves the same behaviour.
- Add no helper for a single use.
- Leave the app code alone.

## What is worth a change

${slots.hygiene.rules.tests}

${slots.hygiene.reading}

**The checks:**

${slots.checks.command}`,
)
