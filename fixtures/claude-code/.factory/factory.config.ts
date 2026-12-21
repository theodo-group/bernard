import { defineConfig } from '@theodo/bernard/config'

export default defineConfig({
  harness: 'claude-code',
  project: { name: 'Fixture', language: 'French' },
  adapters: { forge: { type: 'github' } },
})
