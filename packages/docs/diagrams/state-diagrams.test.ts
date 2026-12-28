import { appendFileSync, cpSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { tempFolder } from '@bernard/testing/temp-folder'
import { describe, expect, it } from 'vitest'
import { pipelinePage } from '../../cli/src/overlay/pipeline.ts'
import { DRAWING } from './pipeline-page.ts'
import { staleImages, withImages } from './state-diagrams.ts'

const repo = join(import.meta.dirname, '..', '..', '..')
const fence = (source: string) => `\`\`\`mermaid\n${source}\n\`\`\``

const committed = async () => {
  const { page } = await pipelinePage({ cwd: repo, useDefault: true, drawing: DRAWING })
  const images = tempFolder('pipeline-')
  cpSync(join(repo, 'docs', 'assets', 'pipeline'), images, { recursive: true })
  return { diagrams: withImages(page, 'assets/pipeline').diagrams, images }
}

describe('the Mermaid fences of a page', () => {
  it('become a light and a dark image, named after their heading', () => {
    const { page, diagrams } = withImages(
      `## \`api\` graph\n\nText.\n\n${fence('stateDiagram-v2')}\n\nAfter.\n`,
      'assets',
    )
    expect(page).toBe(
      [
        '## `api` graph\n\nText.\n',
        '![State diagram: api graph](assets/api-graph-state-light.svg#gh-light-mode-only)',
        '![State diagram: api graph](assets/api-graph-state-dark.svg#gh-dark-mode-only)\n\nAfter.\n',
      ].join('\n'),
    )
    expect(diagrams).toEqual([
      { name: 'api-graph-state', title: 'State diagram: api graph', source: 'stateDiagram-v2\n' },
    ])
  })

  it('are refused when two share a heading, as one image would replace the other', () => {
    expect(() => withImages(`## A\n${fence('a')}\n${fence('b')}\n`, 'assets')).toThrow('named a-state')
  })
})

describe('the committed state diagrams', () => {
  it('are drawn from the machines of the orchestrator', async () => {
    const { diagrams, images } = await committed()
    expect(diagrams).toHaveLength(3)
    expect(staleImages(diagrams, images)).toEqual([])
  })

  it('are stale once their source changes, one is missing or one is left over', async () => {
    const { diagrams, images } = await committed()
    const [first, ...others] = diagrams
    if (first === undefined) {
      throw new Error('the page draws no diagram')
    }
    rmSync(join(images, 'ticket-state-dark.svg'))
    writeFileSync(join(images, 'gone-state-light.svg'), '<svg/>')
    expect(staleImages([{ ...first, source: `${first.source}  a --> b\n` }, ...others], images)).toEqual([
      'feature-state-light.svg',
      'feature-state-dark.svg',
      'ticket-state-dark.svg',
      'gone-state-light.svg',
    ])
  })

  it('are not stale when another machine drew them a few pixels apart', async () => {
    const { diagrams, images } = await committed()
    appendFileSync(join(images, 'feature-state-light.svg'), ' ')
    expect(staleImages(diagrams, images)).toEqual([])
  })

  it('carry a role and a title', () => {
    const svg = readFileSync(join(repo, 'docs', 'assets', 'pipeline', 'feature-state-light.svg'), 'utf8')
    expect(svg).toMatch(
      /^<svg[^>]* role="img" aria-labelledby="([^"]+)">.*?<title id="\1">State diagram: Feature<\/title>/,
    )
  })
})
