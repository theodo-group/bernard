import { z } from '@theodo/bernard/config'
import { DeclaredShotsSchema } from '../packages/viewer/screenshots/shots.ts'

const Need = z.enum(['docker', 'coder', 'claude-token', 'copilot-token', 'chromium'])

export const handoffs = {
  implement: {
    shots: DeclaredShotsSchema.describe(
      'The pages the ticket changed, one shot each, in the shape of packages/viewer/screenshots/shoot.ts. Empty when no page of the viewer changed.',
    ),
  },
  'ui-review': {
    shots: z.array(z.string().min(1)).describe('The names of the shots judged.'),
    screenshots: z
      .array(z.string().min(1))
      .describe('The paths of the PNGs judged, under `tmp/ui-review/`. Empty when the ticket changed no page.'),
    findings: z
      .array(
        z.strictObject({
          shot: z.string().min(1).describe("The shot's `name`, or the route of a changed page with no shot."),
          severity: z.enum(['blocking', 'major', 'minor', 'nit']),
          criterion: z.string().min(1).describe('The criterion of the `ui-review` prompt the shot breaks.'),
          summary: z.string().min(1).describe('The defect, in one sentence.'),
          evidence: z.string().min(1).describe('What the screenshot or the diff shows.'),
        }),
      )
      .describe('What is wrong with the pages of the ticket. Empty when nothing is.'),
  },
  'apply-review': {
    shots: DeclaredShotsSchema.optional().describe(
      'The shots of the viewer, when the fixes change the pages the ticket shoots: `ui-review` reads them in place of the `implement` shots. Leave out when they stay as they are.',
    ),
    uiFindingsFrom: z
      .string()
      .min(1)
      .nullable()
      .describe('The `ui-review` handoff the `uiVerdicts` answer, or null when no UI review sent the ticket back.'),
    uiVerdicts: z
      .array(
        z.discriminatedUnion('verdict', [
          z.strictObject({ finding: z.int().min(0), verdict: z.literal('fixed') }),
          z.strictObject({ finding: z.int().min(0), verdict: z.literal('contested'), proof: z.string().min(1) }),
        ]),
      )
      .describe(
        "One verdict per finding of `uiFindingsFrom`, `finding` being the finding's position in its `findings`.",
      ),
  },
  write: {
    demos: z
      .array(
        z.strictObject({
          command: z.string().min(1).describe('The shell command that runs the demo, from the repository root.'),
          proves: z.string().min(1).describe('The claim the demo proves: it fails by itself when the claim is false.'),
          needs: z.array(Need).describe('What the demo cannot run without. A demo whose need is missing is not run.'),
        }),
      )
      .describe('The demos the ticket adds or changes, for the `verify` lane to run. Empty for a docs-only ticket.'),
    verdicts: z
      .array(
        z.discriminatedUnion('verdict', [
          z.strictObject({ from: z.string().min(1), finding: z.int().min(0), verdict: z.literal('fixed') }),
          z.strictObject({
            from: z.string().min(1),
            finding: z.int().min(0),
            verdict: z.literal('contested'),
            proof: z.string().min(1),
          }),
        ]),
      )
      .describe(
        "One verdict per finding of each failed lane: `from` is the failure's `handoffDir`, and `finding` the finding's position in its handoff's `findings` (proofread) or `results` (verify). Empty on the first attempt.",
      ),
  },
  proofread: {
    findings: z
      .array(
        z.strictObject({
          file: z.string().min(1),
          line: z.int().min(1).optional(),
          severity: z.enum(['blocking', 'major', 'minor']),
          summary: z.string().min(1).describe('The defect, in one sentence.'),
          evidence: z.string().min(1).describe('The code, doc or demo line that shows it.'),
        }),
      )
      .describe('What is wrong with the docs and demos of the ticket. Empty when nothing is.'),
  },
  config: {
    findingsFrom: z
      .string()
      .min(1)
      .nullable()
      .describe('The validation or code review handoff the verdicts answer, or null when none sent the ticket back.'),
    verdicts: z
      .array(
        z.discriminatedUnion('verdict', [
          z.strictObject({ finding: z.int().min(0), verdict: z.literal('fixed') }),
          z.strictObject({ finding: z.int().min(0), verdict: z.literal('contested'), proof: z.string().min(1) }),
        ]),
      )
      .describe("One verdict per finding of `findingsFrom`, `finding` being the finding's position in its `findings`."),
  },
}
