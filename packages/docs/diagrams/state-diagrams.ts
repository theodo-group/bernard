import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { join } from 'node:path'
import { chromium } from 'playwright'
import type { Theme } from './draw.ts'

const THEMES: Theme[] = ['light', 'dark']
const SECTION = /^(#{2,}) (.+)$|^```mermaid\n([\s\S]*?)^```$/gm

export interface StateDiagram {
  name: string
  title: string
  source: string
}

const xml = (text: string) => text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')

/** Puts a pair of images, light and dark, in place of each Mermaid fence of a page, named after its heading. */
export function withImages(page: string, folder: string): { page: string; diagrams: StateDiagram[] } {
  const diagrams: StateDiagram[] = []
  let heading = ''
  const withPairs = page.replace(SECTION, (...[match, , title, source]: string[]) => {
    if (source === undefined) {
      heading = (title ?? '').replaceAll('`', '')
      return match ?? ''
    }
    const name = `${heading.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-state`
    if (diagrams.some((diagram) => diagram.name === name)) {
      throw new Error(`two diagrams of the page are named ${name}: each one needs a heading of its own`)
    }
    const alt = `State diagram: ${heading}`
    diagrams.push({ name, title: alt, source })
    return THEMES.map((theme) => `![${alt}](${folder}/${name}-${theme}.svg#gh-${theme}-mode-only)`).join('\n')
  })
  return { page: withPairs, diagrams }
}

const stamp = ({ title, source }: StateDiagram) =>
  `<!-- source ${createHash('sha256').update(`${title}\n${source}`).digest('hex')} -->`

const filesOf = (diagrams: StateDiagram[]) =>
  diagrams.flatMap((diagram) => THEMES.map((theme) => ({ diagram, theme, file: `${diagram.name}-${theme}.svg` })))

const orphans = (diagrams: StateDiagram[], dir: string) => {
  const drawn = new Set(filesOf(diagrams).map(({ file }) => file))
  return existsSync(dir) ? readdirSync(dir).filter((file) => !drawn.has(file)) : []
}

// Warning: Chromium measures the text with the machine's fonts, so two machines draw the same source a few pixels
// apart. The check compares the source each SVG was drawn from, never its bytes, and needs no browser.
export function staleImages(diagrams: StateDiagram[], dir: string): string[] {
  const differing = filesOf(diagrams)
    .filter(({ diagram, file }) => {
      const path = join(dir, file)
      return !existsSync(path) || !readFileSync(path, 'utf8').includes(stamp(diagram))
    })
    .map(({ file }) => file)
  return [...differing, ...orphans(diagrams, dir)]
}

function accessible(svg: string, { diagram, theme }: { diagram: StateDiagram; theme: Theme }): string {
  const id = `${diagram.name}-${theme}-title`
  return svg
    .replace(/ role="[^"]*"| aria-roledescription="[^"]*"/g, '')
    .replace(
      /^<svg([^>]*)>/,
      `<svg$1 role="img" aria-labelledby="${id}">${stamp(diagram)}<title id="${id}">${xml(diagram.title)}</title>`,
    )
}

export async function drawImages(diagrams: StateDiagram[], dir: string): Promise<void> {
  const browser = await chromium.launch()
  try {
    const page = await browser.newPage()
    await page.addScriptTag({ path: createRequire(import.meta.url).resolve('mermaid/dist/mermaid.min.js') })
    mkdirSync(dir, { recursive: true })
    for (const { diagram, theme, file } of filesOf(diagrams)) {
      const config = {
        startOnLoad: false,
        theme: theme === 'dark' ? 'dark' : 'default',
        // Warning: Mermaid's dark edge labels, #ccc on #585858, fail the 4.5:1 of WCAG 1.4.3: their background is darkened.
        ...(theme === 'dark' && { themeVariables: { edgeLabelBackground: '#333333' } }),
        fontFamily: 'Arial, Helvetica, sans-serif',
        htmlLabels: true,
        layout: 'dagre',
        deterministicIds: true,
      }
      const input = JSON.stringify({ config, id: `${diagram.name}-${theme}`, source: diagram.source })
      const svg = await page.evaluate<string>(`(async ({ config, id, source }) => {
        mermaid.initialize(config)
        const { svg } = await mermaid.render(id, source)
        const drawn = new DOMParser().parseFromString(svg, 'text/html').querySelector('svg')
        const [, , width, height] = drawn.getAttribute('viewBox').split(' ')
        for (const edge of drawn.querySelectorAll('[data-points]')) {
          edge.removeAttribute('data-points')
        }
        drawn.setAttribute('width', Math.ceil(width))
        drawn.setAttribute('height', Math.ceil(height))
        return new XMLSerializer().serializeToString(drawn)
      })(${input})`)
      writeFileSync(join(dir, file), `${accessible(svg, { diagram, theme })}\n`)
    }
  } finally {
    await browser.close()
  }
  for (const file of orphans(diagrams, dir)) {
    rmSync(join(dir, file))
  }
}
