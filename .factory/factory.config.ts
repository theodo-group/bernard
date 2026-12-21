import { defineConfig } from '@theodo/bernard/config'
import { codeReview, coreReviewers } from '@theodo/bernard/prompts'
import { adr } from './prompts/adr.ts'
import { config } from './prompts/config.ts'
import { idr } from './prompts/idr.ts'
import { plan } from './prompts/plan.ts'
import { refine } from './prompts/refine.ts'

// Every field is described in docs/overlay.md. The ones left out take the core's defaults.
export default defineConfig({
  harness: 'claude-code',
  project: { name: 'Bernard the Taktician', language: 'English' },
  paths: { features: 'docs/features', scratch: 'tmp/factory' },
  models: {
    claudeCode: { fast: 'haiku', balanced: 'haiku', deep: 'opus' },
  },
  adapters: {
    forge: { type: 'github', waitForPushChecks: false },
    runner: {
      type: 'coder',
      template: 'ai-mod-factory',
      repo: 'theodo-group/bernard',
      dockerfile: '.factory/coder/Dockerfile',
      local: true,
    },
    telemetry: { type: 'branch' },
    tracker: {
      type: 'github',
      statuses: {
        started: { Status: 'Dev team', 'Team progress': 'In progress' },
        inReview: { Status: 'Dev team', 'Team progress': 'Ready for next team' },
        // Warning: a run is done once its pull request is ready for the team to merge, not once it is merged.
        done: { Status: 'Dev team', 'Team progress': 'Ready for next team' },
      },
    },
  },
  maintenance: {
    app: ['packages/**/*.{ts,tsx}', '{scripts,demo/scripts}/**/*.{ts,sh}', 'demo/app/src/**'],
    tests: ['**/*.test.{ts,tsx}', 'packages/*/test/**', 'packages/testing/src/**'],
    exclude: ['fixtures/**', 'demo/app/.claude/**', 'demo/app/.factory/**'],
  },
  slots: {
    checks: {
      command: `\`pnpm lint\`, \`pnpm typecheck\`, \`pnpm test\`, \`pnpm check:consumers\`, \`pnpm check:sync\` and \`pnpm check:docs\`.
If relelvant, also run \`pnpm test:int <file-path>\`. Avoid running the whole suite because the harness already takes care of it.`,
    },
    context: {
      sources: `- \`CLAUDE.md\`: the project stage and its principles.
- \`README.md\`: what the factory is, and its commands.
- \`CONTRIBUTING.md\`: the repo's layout, the boundaries between the packages, the checks to run, \`cliProject\`, with which an integration test drives \`bernard run\`, and § Tests: where a test lives and how it is titled. A criterion about what \`bernard run\` does is proven through \`bernard run\`, not by a test of each part it wires.
- \`CONTEXT.md\`: the index of the vocabulary, with the terms to avoid. The terms live in \`docs/glossary/\`: read the section you need, and cite \`docs/glossary/<section>.md § <term>\`.
- \`packages/contracts/src/core/slots/review.ts\`, the slot \`review.tests.criteria\`: what code review demands of a test: each branch of the code under test, a condition, an early return, a caught error or a refusal, reached by a scenario of its own, and assertions that prove all an acceptance criterion and a title promise.
- \`docs/idr/\`: the rules of how the factory is built today, by subject. Code follows them.
- \`docs/adr/\`: the decisions and their reasons, as a dated log. One that is \`Superseded\` no longer holds. TODO: until each subject has its IDR, its ADRs still hold the rules.
- \`core/README.md\`: the format and writing rules for core content.
- \`SECTIONS\` in \`packages/docs/.vitepress/config.ts\`: the pages of the documentation site.`,
    },
    feature: {
      closes:
        "Write `Closes #<number>`, the number of the feature's issue of `theodo-group/bernard`, such as `Closes #331` for the feature `issue-331`: GitHub closes it when the feature's pull request merges. The description must hold it.",
    },
    ticket: {
      format: ({ paths }) =>
        `A ticket is an issue of \`theodo-group/bernard\`, and its feature is named after the issue's number, such as \`issue-331\` for #331: read it with \`gh issue view <number> --comments\`. Its body states the goal, scope and acceptance criteria. The \`plan\` step's output lives in \`${paths.features}/<feature>/\`.`,
    },
    review: {
      detectors: `| Family | Detector | Guarantee |
|---|---|---|
| A type error, including an unchecked index access | \`tsc\` strict with \`noUncheckedIndexedAccess\` | hard |
| A non-null assertion (\`!\`) or an unsafe type assertion (\`as\`) | Biome \`noNonNullAssertion\`, \`noUnsafeTypeAssertion\` | hard |
| A barrel file or an \`export *\` | Biome \`noBarrelFile\`, \`noReExportAll\` | hard |
| Formatting and import order | Biome formatter and \`organizeImports\` | hard |
| A file that no production source consumes | \`knip --production\` | hard |
| An export or a type that no production source consumes | \`knip --production\` | baseline: the files listed under \`ignoreIssues\` in \`knip.json\` |
| A generated file that no longer matches the config | \`pnpm check:sync\` | hard |
| A \`docs/pipeline.md\` that no longer matches the state machines | \`pnpm check:docs\` | hard |
| A dead link, or a markdown file neither a page of the documentation site nor declared as none | \`pnpm check:docs\` | hard |`,
      generated:
        '`.claude/agents,.claude/skills,fixtures/claude-code/.claude,fixtures/copilot/.github,fixtures/pi/.pi,fixtures/starters/azure-devops/.claude,fixtures/starters/github/.claude,fixtures/starters/gitlab/.claude`, the copies `bernard sync` renders from the skills the configs declare.',
    },
  },
  skills: {
    adr: {
      description:
        'Write an architecture decision record in docs/adr/, or supersede one. Use it before writing any ADR, as it first checks that the decision deserves one.',
      prompt: adr(),
    },
    idr: {
      description:
        'Write or update an implementation decision record in docs/idr/, the rules of how the factory is built today, by subject. Use it whenever a change alters such a rule, and after writing an ADR.',
      prompt: idr(),
    },
    refine: {
      description:
        'Refine the board with the user, ticket by ticket. Picks the task the board needs most, either filling in the backlog or refining tickets for the dev team.',
      prompt: refine(),
    },
    plan: {
      description: 'Plan a feature for the dev team, from the project tracker and the codebase.',
      prompt: plan(),
      disableModelInvocation: true,
    },
    config: {
      description:
        "Change the repository's tooling config for a ticket, until the checks are green. Leaves the change uncommitted.",
      prompt: config(),
      disableModelInvocation: true,
    },
    'code-review': {
      description:
        'Review the current change with three specialist reviewers (quality, security and bugs, tests) and merge their findings into one review handoff. Read-only.',
      prompt: codeReview(),
      subagents: coreReviewers,
      argumentHint: '[base-ref]',
      disableModelInvocation: true,
    },
  },
  defaultPipeline: 'feature',
})
