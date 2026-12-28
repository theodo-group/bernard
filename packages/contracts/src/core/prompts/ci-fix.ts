import { z } from 'zod'
import type { CoreContext } from '#contracts/core/slots.ts'
import { definePrompt } from '#contracts/prompt/prompt.ts'

export const ciFix = definePrompt(
  z.strictObject({}),
  (_params, { slots }: CoreContext) => `# Fixing a red CI

\`bernard merge\` or \`bernard ready-for-review\` failed with the class \`ci-red\`: the checks of the branch's last commit are red. The failed attempt's handoff, \`handoff.json\` in the \`handoffDir\` of the request's last \`failures\` entry, holds \`failedChecks\`, one \`{ name, state, link }\` per failed check, the state in the forge's own words (\`TIMED_OUT\`, \`CANCELLED\`, \`broken\`…). The step after yours runs the same command again: it pushes your fix and waits for the checks of the new commit.

You run headless: nobody answers a question. Decide and log the decision, or return \`blocked\`.

## Each attempt

1. **Diagnose.** For each failed check, read its log with \`bernard merge --failed-log '<link>'\`, or \`bernard ready-for-review --failed-log '<link>'\` when that is the command that failed. On a forge that cannot serve the log, it prints the link back: read the cause from the check's name and from running the project's checks locally. Read the error before changing anything: never run a check again hoping it passes, and never call a failure flaky without evidence.
2. **A cause outside the code ends the round.** A missing secret, a runner that does not start, a service the check needs that is down, an expired credential: \`blocked\`, naming the check and the cause. No fix of yours can change it.
3. **Fix the cause, not the symptom**, whether the branch brought it or not, a flaky test included. No skipped test, no weakened assertion, no silenced warning.
4. **Verify locally.** Run the project's checks, under _Checks_ below, and leave nothing red.
5. **Commit.** A commit on the branch that follows the project's commit conventions. Never push: the command does.

## Checks

${slots.checks.command}

## One round

One round of fixes per attempt: the step's failure budget in the graph, \`maxFailures\`, not you, decides whether the checks run again after a new red. \`passed\` only with a new commit and the project's checks green: without a commit, the same checks stay red. Copy nothing from a log into your handoff or your \`error\`: it goes into the ticket's committed record, and a log line can carry a credential no filter catches. Name each failed check and its cause in your own words.`,
)
