import { fillSlots, type PromptContext } from '@theodo/bernard/config'

const featureDocuments = ({
  paths,
  harness,
}: PromptContext) => `- \`${paths.features}/<feature>/plan.md\`: the use cases and their rules, the target design, the API and the work items. The reference implementation is the one \`${harness.contextFile}\` names.

A ticket's acceptance criteria hold each rule of the plan it delivers, with its exact boundaries and refused values.`

export const slots = fillSlots({
  checks: { command: '`pnpm check`: the type-check, then every test against the database in `DATABASE_URL`.' },
  context: {
    sources: ({ harness }) => `- \`${harness.contextFile}\`: the conventions, the layout and what not to touch.`,
  },
  feature: { documents: featureDocuments },
  tickets: { documents: featureDocuments },
  ticket: {
    format: ({ paths }) =>
      `\`${paths.features}/<feature>/tickets/<ticket>-<slug>.md\`, \`<feature>\` and \`<ticket>\` being the request's: the \`tickets\` step numbers each ticket on two digits. It holds its title and the ticket it depends on, its goal, its scope (the files and modules it creates or changes), numbered acceptance criteria, and what is out of its scope.`,
  },
  review: {
    detectors: `| Family | Detector | Guarantee |
|---|---|---|
| A type error, including an unchecked index access or an optional property set to \`undefined\` | \`tsc\` strict with \`noUncheckedIndexedAccess\` and \`exactOptionalPropertyTypes\` | hard |
| Syntax Node cannot run: enums, namespaces, parameter properties | \`tsc\` with \`erasableSyntaxOnly\` | hard |
| A behaviour a test covers | \`node --test\` in \`pnpm check\` | only for the cases the tests exercise |`,
  },
})
