import { defineConfig } from '@theodo/bernard/config'

export default defineConfig({
  harness: 'copilot',
  project: { name: 'Fixture' },
  adapters: { forge: { type: 'github' } },
  models: { copilot: { deep: 'claude-opus-5.5' } },
})
