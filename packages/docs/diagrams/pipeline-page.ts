import { join } from 'node:path'
import { pipelinePage } from '../../cli/src/pipeline.ts'

const ALT =
  "A feature's run, from its plan to its pull request: the upstream steps, the tickets, each ticket's graph, the gates and the record."

export const DRAWING = `![${ALT}](assets/feature-run-light.svg#gh-light-mode-only)
![${ALT}](assets/feature-run-dark.svg#gh-dark-mode-only)`

async function main(): Promise<void> {
  const cwd = join(import.meta.dirname, '..', '..', '..')
  const check = process.argv.includes('--check')
  const { upToDate } = await pipelinePage({ cwd, useDefault: true, out: 'docs/pipeline.md', check, drawing: DRAWING })
  if (check && !upToDate) {
    process.stderr.write('docs/pipeline.md is stale, run pnpm docs:pipeline\n')
    process.exit(1)
  }
}

if (process.argv[1] === import.meta.filename) {
  await main()
}
