import { reviewQuality } from '#contracts/core/agents/review/quality.ts'
import { reviewSecurityBugs } from '#contracts/core/agents/review/security-bugs.ts'
import { reviewTests } from '#contracts/core/agents/review/tests.ts'

export const coreReviewers = [reviewQuality, reviewSecurityBugs, reviewTests]
