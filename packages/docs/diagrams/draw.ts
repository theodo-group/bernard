import { existsSync, globSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'

export type Theme = 'light' | 'dark'

type Tone = 'plain' | 'accent' | 'muted'

interface Box {
  x: number
  y: number
  w: number
  h: number
  lines: string[]
  tone?: Tone
}

interface Arrow {
  points: [number, number][]
  dashed?: boolean
}

interface Label {
  x: number
  y: number
  text: string
  anchor?: 'start' | 'middle' | 'end'
  bold?: boolean
}

export interface Diagram {
  name: string
  title: string
  desc: string
  width: number
  height: number
  boxes: Box[]
  arrows: Arrow[]
  labels?: Label[]
}

const PALETTES: Record<Theme, Record<Tone | 'ink' | 'soft' | 'line', string>> = {
  light: {
    plain: '#ffffff',
    accent: '#ffe3d6',
    muted: '#f1f2f5',
    ink: '#1f2a44',
    soft: '#5b6478',
    line: '#7a8399',
  },
  dark: {
    plain: '#1f2430',
    accent: '#5a2f1f',
    muted: '#2a2f3c',
    ink: '#eef0f6',
    soft: '#aab1c3',
    line: '#8b93a8',
  },
}

const FONT = 'system-ui, -apple-system, Segoe UI, Roboto, sans-serif'
const SIZE = 14
const LINE_HEIGHT = 20
// A glyph of the font is at most this many em wide on average: the drawer measures nothing else.
const GLYPH_EM = 0.6

const xml = (text: string) => text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')

const fits = (text: string, width: number) => text.length * SIZE * GLYPH_EM <= width

export function draw(diagram: Diagram, theme: Theme): string {
  const palette = PALETTES[theme]
  const id = `${diagram.name}-${theme}`
  const out: string[] = [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${diagram.width} ${diagram.height}" width="${diagram.width}" height="${diagram.height}" role="img" aria-labelledby="${id}-title ${id}-desc" font-family="${FONT}" font-size="${SIZE}">`,
    `  <title id="${id}-title">${xml(diagram.title)}</title>`,
    `  <desc id="${id}-desc">${xml(diagram.desc)}</desc>`,
    '  <defs>',
    `    <marker id="${id}-head" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="8" markerHeight="8" orient="auto"><path d="M0 0L10 5L0 10z" fill="${palette.line}"/></marker>`,
    '  </defs>',
  ]
  for (const box of diagram.boxes) {
    const tone = box.tone ?? 'plain'
    const top = box.y + (box.h - box.lines.length * LINE_HEIGHT) / 2
    out.push(
      `  <rect x="${box.x}" y="${box.y}" width="${box.w}" height="${box.h}" rx="8" fill="${palette[tone]}" stroke="${palette.line}" stroke-width="1.5"/>`,
    )
    box.lines.forEach((line, index) => {
      if (!fits(line, box.w - 16)) {
        throw new Error(`${diagram.name}: "${line}" does not fit in its ${box.w}px box`)
      }
      const first = index === 0
      out.push(
        `  <text x="${box.x + box.w / 2}" y="${top + index * LINE_HEIGHT + 15}" text-anchor="middle" fill="${first ? palette.ink : palette.soft}"${first ? ' font-weight="600"' : ''}>${xml(line)}</text>`,
      )
    })
  }
  for (const arrow of diagram.arrows) {
    const path = arrow.points.map(([x, y], index) => `${index === 0 ? 'M' : 'L'}${x} ${y}`).join(' ')
    out.push(
      `  <path d="${path}" fill="none" stroke="${palette.line}" stroke-width="1.5"${arrow.dashed ? ' stroke-dasharray="5 4"' : ''} marker-end="url(#${id}-head)"/>`,
    )
  }
  for (const label of diagram.labels ?? []) {
    out.push(
      `  <text x="${label.x}" y="${label.y}" text-anchor="${label.anchor ?? 'start'}" fill="${label.bold ? palette.ink : palette.soft}"${label.bold ? ' font-weight="600"' : ''}>${xml(label.text)}</text>`,
    )
  }
  out.push('</svg>', '')
  return out.join('\n')
}

const THEMES: Theme[] = ['light', 'dark']

export function drawAll(diagrams: Diagram[]): Map<string, string> {
  const files = new Map<string, string>()
  for (const diagram of diagrams) {
    for (const theme of THEMES) {
      files.set(`${diagram.name}-${theme}.svg`, draw(diagram, theme))
    }
  }
  return files
}

const orphans = (drawn: Map<string, string>, dir: string) =>
  existsSync(dir) ? readdirSync(dir).filter((file) => /-(light|dark)\.svg$/.test(file) && !drawn.has(file)) : []

export function stale(diagrams: Diagram[], dir: string): string[] {
  const drawn = drawAll(diagrams)
  const differing = [...drawn]
    .filter(([file, svg]) => !existsSync(join(dir, file)) || readFileSync(join(dir, file), 'utf8') !== svg)
    .map(([file]) => file)
  return [...differing, ...orphans(drawn, dir)]
}

export function write(diagrams: Diagram[], dir: string): void {
  mkdirSync(dir, { recursive: true })
  const drawn = drawAll(diagrams)
  for (const [file, svg] of drawn) {
    writeFileSync(join(dir, file), svg)
  }
  for (const file of orphans(drawn, dir)) {
    rmSync(join(dir, file))
  }
}

async function main(): Promise<void> {
  const repo = join(import.meta.dirname, '..', '..', '..')
  const dirFlag = process.argv.indexOf('--dir')
  const dirValue = dirFlag === -1 ? undefined : process.argv[dirFlag + 1]
  if (dirFlag !== -1 && dirValue === undefined) {
    throw new Error('--dir needs a directory')
  }
  const assets = dirValue === undefined ? join(repo, 'docs', 'assets') : dirValue
  const sources = globSync('packages/docs/diagrams/sources/*.ts', { cwd: repo }).sort()
  const diagrams: Diagram[] = []
  for (const source of sources) {
    const loaded: { diagram: Diagram } = await import(pathToFileURL(join(repo, source)).href)
    diagrams.push(loaded.diagram)
  }
  if (process.argv.includes('--check')) {
    const files = stale(diagrams, assets)
    if (files.length > 0) {
      process.stderr.write(
        `Stale diagrams, run pnpm docs:diagrams: ${files.map((file) => `docs/assets/${file}`).join(', ')}\n`,
      )
      process.exit(1)
    }
    return
  }
  write(diagrams, assets)
}

if (process.argv[1] === import.meta.filename) {
  await main()
}
