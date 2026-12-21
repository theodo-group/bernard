import { defineConfig } from '@theodo/bernard/config'

export default defineConfig({
  harness: 'pi',
  project: { name: 'Fixture', language: 'French' },
  adapters: { forge: { type: 'github' } },
  models: { pi: { balanced: 'anthropic/claude-sonnet-5-5', deep: 'anthropic/claude-opus-5-5' } },
})
