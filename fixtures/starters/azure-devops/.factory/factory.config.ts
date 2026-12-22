import { defineConfig } from '@theodo/bernard/config'
import { skills } from './skills.js'
import { slots } from './slots.js'

// Every field is described in docs/overlay.md. The ones left out take the core's defaults.
export default defineConfig({
  harness: 'claude-code',
  project: { name: 'Starter', language: 'English' },
  // The env vars whose values never reach a committed record: the harnesses' credentials.
  paths: { features: 'docs/features', scratch: 'tmp/factory' },
  adapters: { forge: { type: 'azure-devops' } },
  slots,
  skills,
})
