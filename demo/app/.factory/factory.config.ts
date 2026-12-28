import { defineConfig } from '@theodo/bernard/config'
import { slots } from './slots.ts'

export default defineConfig({
  harness: 'claude-code',
  project: { name: 'Expense demo' },
  // The names a forge's push rule accepts (`demo/scripts/pipelines/branch-names.sh`): no `ticket/` prefix.
  branches: { feature: 'feat/{feature}-{slug}', ticket: 'feat/{feature}.{ticket}' },
  models: { copilot: { fast: 'claude-haiku-5.5', balanced: 'claude-sonnet-5.5', deep: 'claude-opus-5.5' } },
  adapters: {
    forge: { type: 'github' },
    runner: { type: 'coder', template: 'factory-demo', repo: 'app' },
    // The app runs from demo/.state/app: its runs land in demo/runs, where `pnpm demo:viewer` follows them.
    telemetry: { type: 'jsonl', dir: '../../runs' },
  },
  slots,
  defaultPipeline: 'feature',
})
