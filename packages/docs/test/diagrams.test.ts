import { globSync, readFileSync } from 'node:fs'
import { basename, join } from 'node:path'
import { describe, expect, it } from 'vitest'

const repo = join(import.meta.dirname, '..', '..', '..')

const names = () =>
  globSync('packages/docs/diagrams/sources/*.ts', { cwd: repo })
    .map((file) => basename(file, '.ts'))
    .sort()

const svg = (name: string, theme: string) => readFileSync(join(repo, 'docs', 'assets', `${name}-${theme}.svg`), 'utf8')

describe('the committed diagrams', () => {
  it('are the four diagrams of the plan', () => {
    expect(names()).toEqual(['factory-structure', 'feature-run', 'harness-files', 'sync'])
  })

  it('are one light and one dark SVG per source, each with role, title and description', () => {
    for (const name of names()) {
      for (const theme of ['light', 'dark']) {
        expect(svg(name, theme)).toContain('role="img"')
        expect(svg(name, theme)).toMatch(/<title id="[^"]+">[^<]+<\/title>/)
        expect(svg(name, theme)).toMatch(/<desc id="[^"]+">[^<]+<\/desc>/)
      }
    }
  })

  it('use a different palette in light and dark', () => {
    const palette = (name: string, theme: string) =>
      svg(name, theme)
        .match(/#[0-9a-fA-F]{6}\b/g)
        ?.sort()
        .join()
    for (const name of names()) {
      expect(palette(name, 'light')).not.toEqual(palette(name, 'dark'))
    }
  })
})
