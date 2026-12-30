import { defineConfig } from '@theodo/bernard/config'
import { skills } from './skills.ts'
import { slots } from './slots.ts'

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
  // Warning: a shorter timer ends before the next launches on Coder, and a series never reaches the limit of workspaces.
  dryRun: { command: 'sleep 600' },
  slots,
  skills,
  defaultPipeline: 'feature',
})
