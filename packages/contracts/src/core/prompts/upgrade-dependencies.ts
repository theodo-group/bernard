import { z } from 'zod'
import type { CoreContext } from '#contracts/core/slots.ts'
import { definePrompt } from '#contracts/prompt/prompt.ts'

export const upgradeDependencies = definePrompt(
  z.strictObject({}),
  (_params, { slots }: CoreContext) => `Upgrade the vulnerable dependencies the ticket lists.

- Take the smallest upgrade that resolves the advisories, within the same major when there is one.
- Upgrade the direct dependency that brings the vulnerable one. Force a version only when no upgrade resolves it.
- Remove a dependency nothing uses.
- Add no dependency, silence no advisory, and change only the code an upgrade breaks.
- A criterion is met when the package manager's audit no longer reports its advisories.

${slots.maintenance.ticket}

**The checks:**

${slots.checks.command}`,
)
