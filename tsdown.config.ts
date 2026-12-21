import { defineConfig } from 'tsdown'

// The package (ADR-0011): the CLI, the module a project's config imports `defineConfig` from, and the one it imports
// the core's prompts from. The workspace packages are bundled in. The dependencies of package.json are imported, not bundled, and the build fails on any
// other package it would bundle.
export default defineConfig({
  entry: {
    bin: 'packages/cli/src/bin.ts',
    config: 'packages/contracts/src/config.ts',
    prompts: 'packages/contracts/src/core/core.ts',
  },
  platform: 'node',
  dts: { entry: ['packages/contracts/src/config.ts', 'packages/contracts/src/core/core.ts'] },
  // The dependencies of package.json, written out: knip reads only literal values here to count them as used.
  deps: {
    neverBundle: [
      '@opentelemetry/api',
      '@opentelemetry/exporter-trace-otlp-http',
      '@opentelemetry/resources',
      '@opentelemetry/sdk-trace',
      '@opentelemetry/semantic-conventions',
      '@clack/prompts',
      'handlebars',
      'jiti',
      'mongodb',
      'verkit',
      'xstate',
      'yaml',
      'zod',
    ],
    onlyBundle: [],
  },
})
