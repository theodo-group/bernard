import { readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { jsonlTelemetry } from '@bernard/telemetry/jsonl'
import tailwindcss from '@tailwindcss/vite'
import { tanstackRouter } from '@tanstack/router-plugin/vite'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'
import { recordBuildInputs } from './build-inputs.ts'
import { endingOf, type LaunchEnding } from './dev/launch-endings.ts'
import { recentDates } from './dev/recent-dates.ts'
import { simulatedActions } from './dev/simulated-actions.ts'
import { MERMAID_DIAGRAM, mermaidDiagramsOnly } from './mermaid-diagram.ts'
import { readFixtureProject } from './screenshots/fixture-server.ts'
import { createApi } from './server/api.ts'

const repo = join(import.meta.dirname, '..', '..')

// In development, the viewer follows the runs of the default telemetry, this repo's own unless BERNARD_RUNS names
// another folder of runs. `bernard view` serves the build on a project's telemetry instead.
const runs = resolve(repo, process.env.BERNARD_RUNS ?? 'tmp/factory/runs')

export default defineConfig({
  root: import.meta.dirname,
  plugins: [
    tanstackRouter({
      target: 'react',
      autoCodeSplitting: true,
      routesDirectory: join(import.meta.dirname, 'src', 'routes'),
      generatedRouteTree: join(import.meta.dirname, 'src', 'routeTree.gen.ts'),
    }),
    react(),
    tailwindcss(),
    mermaidDiagramsOnly(MERMAID_DIAGRAM),
    recordBuildInputs({ root: repo, file: join(repo, 'dist', 'viewer-inputs.json') }),
    {
      name: 'factory-api',
      configureServer(server) {
        let ending: LaunchEnding = 'started'
        // biome-ignore lint/complexity/useMaxParams: Connect fixes this signature
        server.middlewares.use((request, _response, next) => {
          ending = endingOf(request.headers.cookie)
          next()
        })
        const actions = simulatedActions({ ending: () => ending })
        server.middlewares.use(
          createApi(jsonlTelemetry(runs), {
            actions,
            readProject: readFixtureProject(join(repo, 'fixtures', 'viewer-run'), (json) =>
              recentDates(json, new Date()),
            ),
            version: JSON.parse(readFileSync(join(repo, 'package.json'), 'utf8')).version,
            warn: (line) => console.error(line),
          }),
        )
      },
    },
  ],
  server: { port: 4321, proxy: { '/docs': { target: 'http://localhost:5173', ws: true } } },
  build: {
    // `bernard view` serves the build from this repo's source, and each release attaches it (ADR-0032).
    outDir: join(repo, 'dist', 'viewer'),
    emptyOutDir: true,
    // Mermaid's shared chunk weighs over 500 kB, and loads only on the machines page.
    chunkSizeWarningLimit: 600,
  },
})
