import { defineConfig, definePrompt, type PromptContext, z } from '@theodo/bernard/config'

const featureDocuments = ({
  paths,
  harness,
}: PromptContext) => `- \`${paths.features}/<feature>/plan.md\`: the use cases and their rules, the target design, the API and the work items. The reference implementation is the one \`${harness.contextFile}\` names.

A ticket's acceptance criteria hold each rule of the plan it delivers, with its exact boundaries and refused values.`

export default defineConfig({
  harness: 'claude-code',
  project: { name: 'Expense demo' },
  // The names a forge's push rule accepts (`demo/scripts/branch-names.sh`): no `ticket/` prefix.
  branches: { feature: 'feat/{feature}-{slug}', ticket: 'feat/{feature}.{ticket}' },
  models: { copilot: { fast: 'claude-haiku-5.5', balanced: 'claude-sonnet-5.5', deep: 'claude-opus-5.5' } },
  adapters: {
    forge: { type: 'github' },
    runner: { type: 'coder', template: 'factory-demo', repo: 'app' },
    // The app runs from demo/.state/app: its runs land in demo/runs, where `pnpm demo:viewer` follows them.
    telemetry: { type: 'jsonl', dir: '../../runs' },
  },
  slots: {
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
  },
  defaultPipeline: 'feature',
  skills: {
    plan: {
      description: 'Plan a feature with the developer, in its `plan.md`.',
      prompt: definePrompt(
        z.strictObject({}),
        (_params, { paths }) =>
          `Plan the feature with the developer, then write its plan to \`${paths.features}/<feature>/plan.md\`: its goal, the approach, the files and modules it changes, the decisions taken and why, and how each acceptance criterion is checked. Ask the developer what the codebase leaves open.`,
      )(),
      disableModelInvocation: true,
    },
  },
})
