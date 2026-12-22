import { reviewQuality } from '#contracts/core/agents/review/quality.ts'
import { reviewSecurityBugs } from '#contracts/core/agents/review/security-bugs.ts'
import { reviewTests } from '#contracts/core/agents/review/tests.ts'
import { coreReviewers } from '#contracts/core/agents/review.ts'
import { addressComments } from '#contracts/core/prompts/address-comments.ts'
import { appHygiene } from '#contracts/core/prompts/app-hygiene.ts'
import { applyReview } from '#contracts/core/prompts/apply-review.ts'
import { ciFix } from '#contracts/core/prompts/ci-fix.ts'
import { codeReview } from '#contracts/core/prompts/code-review.ts'
import { implement } from '#contracts/core/prompts/implement.ts'
import { improveApp } from '#contracts/core/prompts/improve-app.ts'
import { improveTests } from '#contracts/core/prompts/improve-tests.ts'
import { maintenanceTickets } from '#contracts/core/prompts/maintenance-tickets.ts'
import { optimise } from '#contracts/core/prompts/optimise.ts'
import { prepare } from '#contracts/core/prompts/prepare.ts'
import { report } from '#contracts/core/prompts/report.ts'
import { testHygiene } from '#contracts/core/prompts/test-hygiene.ts'
import { tickets } from '#contracts/core/prompts/tickets.ts'
import { upgradeDependencies } from '#contracts/core/prompts/upgrade-dependencies.ts'
import { validate } from '#contracts/core/prompts/validate.ts'
import { type CoreContext, coreSlots } from '#contracts/core/slots.ts'

// Warning: the module projects import as `@theodo/bernard/prompts` (tsdown.config.ts).
/** @public Imported by a project's config. */
export type { CoreContext }
/** @public Imported by a project's config. */
export {
  addressComments,
  appHygiene,
  applyReview,
  ciFix,
  codeReview,
  coreReviewers,
  coreSlots,
  implement,
  improveApp,
  improveTests,
  maintenanceTickets,
  optimise,
  prepare,
  report,
  reviewQuality,
  reviewSecurityBugs,
  reviewTests,
  testHygiene,
  tickets,
  upgradeDependencies,
  validate,
}
