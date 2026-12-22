import { z } from 'zod'
import type { CoreContext } from '#contracts/core/slots.ts'
import { definePrompt } from '#contracts/prompt/prompt.ts'

export const testHygiene = definePrompt(
  z.strictObject({}),
  (
    _params,
    { slots }: CoreContext,
  ) => `You read the tests the maintenance run of the day looks at, and say what is worth fixing. Your kind is the tests.

${slots.hygiene.reading}

## What to look for

The **\`test-hygiene\`** rules say what is worth a change, and the \`tickets\` step checks your findings against them too: ${slots.hygiene.rules.tests}

When nothing stands out, \`findings\` is empty.`,
)
