import { existsSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { type Diagram, draw, drawAll, stale, write } from '#docs/diagrams/draw.ts'

const diagram: Diagram = {
  name: 'demo',
  title: 'A demo & more',
  desc: 'Two boxes and an arrow.',
  width: 300,
  height: 100,
  boxes: [
    { x: 10, y: 10, w: 100, h: 60, lines: ['One', 'first'], tone: 'accent' },
    { x: 190, y: 10, w: 100, h: 60, lines: ['Two'] },
    { x: 100, y: 80, w: 100, h: 20, lines: [] },
  ],
  arrows: [
    {
      points: [
        [110, 40],
        [190, 40],
      ],
    },
    {
      points: [
        [110, 60],
        [190, 60],
      ],
      dashed: true,
    },
  ],
  labels: [
    { x: 5, y: 95, text: 'plain' },
    { x: 295, y: 95, text: 'strong', anchor: 'end', bold: true },
  ],
}

describe('draw', () => {
  it('gives the same bytes for the same diagram', () => {
    expect(draw(diagram, 'light')).toBe(draw(diagram, 'light'))
  })

  it('carries role, a title and a description, escaped', () => {
    const svg = draw(diagram, 'dark')
    expect(svg).toContain('role="img"')
    expect(svg).toContain('<title id="demo-dark-title">A demo &amp; more</title>')
    expect(svg).toContain('<desc id="demo-dark-desc">Two boxes and an arrow.</desc>')
  })

  it('uses a different palette for each theme', () => {
    const fills = (svg: string) => [...svg.matchAll(/fill="(#[0-9a-f]{6})"/g)].map((match) => match[1])
    expect(fills(draw(diagram, 'light'))).not.toEqual(fills(draw(diagram, 'dark')))
  })

  it('gives a light and a dark file per diagram', () => {
    expect([...drawAll([diagram]).keys()]).toEqual(['demo-light.svg', 'demo-dark.svg'])
  })

  it('dashes only the dashed arrow', () => {
    expect(draw(diagram, 'light').match(/stroke-dasharray="5 4"/g)).toHaveLength(1)
  })

  it('anchors a label at its start unless told otherwise, and makes a bold one ink', () => {
    const svg = draw(diagram, 'light')
    expect(svg).toContain('text-anchor="start" fill="#5b6478">plain</text>')
    expect(svg).toContain('text-anchor="end" fill="#1f2a44" font-weight="600">strong</text>')
  })

  it("draws a box's first line bold in ink and the others soft", () => {
    const svg = draw(diagram, 'light')
    expect(svg).toContain('y="35" text-anchor="middle" fill="#1f2a44" font-weight="600">One</text>')
    expect(svg).toContain('y="55" text-anchor="middle" fill="#5b6478">first</text>')
  })

  it('draws a box with no line as a rectangle alone', () => {
    const svg = draw({ ...diagram, arrows: [], labels: [], boxes: [{ x: 0, y: 0, w: 50, h: 20, lines: [] }] }, 'light')
    expect(svg).toContain('<rect')
    expect(svg).not.toContain('<text')
  })

  it("accepts a line exactly as wide as its box's inner width", () => {
    const exact = { ...diagram, boxes: [{ x: 0, y: 0, w: 100, h: 40, lines: ['0123456789'] }] }
    expect(() => draw(exact, 'light')).not.toThrow()
  })

  it("refuses a line one glyph wider than its box's inner width", () => {
    const over = { ...diagram, boxes: [{ x: 0, y: 0, w: 100, h: 40, lines: ['0123456789a'] }] }
    expect(() => draw(over, 'light')).toThrow('does not fit')
  })

  it('refuses a line wider than its box', () => {
    const wide = { ...diagram, boxes: [{ x: 0, y: 0, w: 60, h: 40, lines: ['far too long for it'] }] }
    expect(() => draw(wide, 'light')).toThrow('does not fit')
  })
})

describe('stale', () => {
  it('lists the missing files, then none once written, then the one that differs', () => {
    const dir = mkdtempSync(join(tmpdir(), 'diagrams-'))
    expect(stale([diagram], dir)).toEqual(['demo-light.svg', 'demo-dark.svg'])
    write([diagram], dir)
    expect(stale([diagram], dir)).toEqual([])
    writeFileSync(join(dir, 'demo-dark.svg'), '<svg/>')
    expect(stale([diagram], dir)).toEqual(['demo-dark.svg'])
  })

  it('lists an SVG no source draws, and write removes it', () => {
    const dir = mkdtempSync(join(tmpdir(), 'diagrams-'))
    write([diagram], dir)
    writeFileSync(join(dir, 'old-dark.svg'), '<svg/>')
    expect(stale([diagram], dir)).toEqual(['old-dark.svg'])
    write([diagram], dir)
    expect(stale([diagram], dir)).toEqual([])
  })

  it('lists every file as missing when the folder does not exist', () => {
    const dir = join(mkdtempSync(join(tmpdir(), 'diagrams-')), 'absent')
    expect(stale([diagram], dir)).toEqual(['demo-light.svg', 'demo-dark.svg'])
  })
})

describe('write', () => {
  it('creates the folder it writes to', () => {
    const dir = join(mkdtempSync(join(tmpdir(), 'diagrams-')), 'nested', 'assets')
    write([diagram], dir)
    expect(existsSync(join(dir, 'demo-light.svg'))).toBe(true)
  })
})
