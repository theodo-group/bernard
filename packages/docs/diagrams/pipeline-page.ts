import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { pipelinePage } from '../../cli/src/overlay/pipeline.ts'
import { drawImages, staleImages, withImages } from './state-diagrams.ts'

const ALT =
  "A feature's run, from its plan to its pull request: the upstream steps, the tickets, each ticket's graph, the gates and the record."

export const DRAWING = `![${ALT}](assets/feature-run-light.svg#gh-light-mode-only)
![${ALT}](assets/feature-run-dark.svg#gh-dark-mode-only)`

async function main(): Promise<void> {
  const cwd = join(import.meta.dirname, '..', '..', '..')
  const out = join(cwd, 'docs', 'pipeline.md')
  const images = join(cwd, 'docs', 'assets', 'pipeline')
  const drawn = await pipelinePage({ cwd, useDefault: true, drawing: DRAWING })
  const { page, diagrams } = withImages(drawn.page, 'assets/pipeline')
  const stale = staleImages(diagrams, images)
  if (process.argv.includes('--check')) {
    const files = [
      ...(existsSync(out) && readFileSync(out, 'utf8') === page ? [] : ['docs/pipeline.md']),
      ...stale.map((file) => `docs/assets/pipeline/${file}`),
    ]
    if (files.length > 0) {
      process.stderr.write(`Stale, run pnpm docs:pipeline: ${files.join(', ')}\n`)
      process.exit(1)
    }
    return
  }
  writeFileSync(out, page)
  if (stale.length > 0 || process.argv.includes('--redraw')) {
    await drawImages(diagrams, images)
  }
}

if (process.argv[1] === import.meta.filename) {
  await main()
}
