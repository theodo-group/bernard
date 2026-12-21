import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { npmReadme } from '#docs/npm-readme.ts'

const repo = mkdtempSync(join(tmpdir(), 'npm-readme-'))
mkdirSync(join(repo, 'docs', 'assets'), { recursive: true })
writeFileSync(join(repo, 'docs', 'assets', 'x-light.svg'), '<svg/>')
writeFileSync(join(repo, 'docs', 'assets', 'x-dark.svg'), '<svg/>')
writeFileSync(join(repo, 'docs', 'guide.md'), '# Guide')
writeFileSync(join(repo, 'logo.svg'), '<svg/>')

const pkg = { name: '@theodo/bernard', version: '1.2.3', github: 'https://github.com/theodo-group/bernard' }
const rewrite = (text: string) => npmReadme(text, { repo, pkg })

describe('npmReadme', () => {
  it('keeps the light image of a pair, served by jsDelivr from the version published', () => {
    const text = [
      '![A diagram](docs/assets/x-light.svg#gh-light-mode-only)',
      '![A diagram](docs/assets/x-dark.svg#gh-dark-mode-only)',
    ].join('\n')
    expect(rewrite(text)).toBe('![A diagram](https://cdn.jsdelivr.net/npm/@theodo/bernard@1.2.3/dist/docs/x-light.svg)')
  })

  it('serves an image of an HTML tag from jsDelivr', () => {
    expect(rewrite('<img src="./docs/assets/x-light.svg" alt="Logo">')).toBe(
      '<img src="https://cdn.jsdelivr.net/npm/@theodo/bernard@1.2.3/dist/docs/x-light.svg" alt="Logo">',
    )
  })

  it('links a file or a folder of the repo on GitHub, at the tag of the version, keeping its anchor', () => {
    expect(rewrite('[Guide](docs/guide.md#next) and [the docs](docs/)')).toBe(
      '[Guide](https://github.com/theodo-group/bernard/blob/v1.2.3/docs/guide.md#next) and [the docs](https://github.com/theodo-group/bernard/tree/v1.2.3/docs)',
    )
  })

  it('leaves an anchor and an absolute URL as they are', () => {
    const text =
      '[Status](#status) <a href="https://www.npmjs.com/package/x"><img src="https://img.shields.io/npm/v/x" alt="v"></a>'
    expect(rewrite(text)).toBe(text)
  })

  it('refuses an image outside docs/assets/, which the package does not ship', () => {
    expect(() => rewrite('![Logo](logo.svg)')).toThrow('the image logo.svg is not in docs/assets/')
  })

  it('refuses a link that leads nowhere', () => {
    expect(() => rewrite('[Gone](docs/gone.md)')).toThrow('docs/gone.md leads nowhere')
  })

  it("rewrites this repo's README with no relative target and no dark image left", () => {
    const root = join(import.meta.dirname, '..', '..', '..')
    const text = npmReadme(readFileSync(join(root, 'README.md'), 'utf8'), { repo: root, pkg })
    expect(text).not.toMatch(/\]\((?![a-z]+:|#)/)
    expect(text).not.toMatch(/(src|href)="(?![a-z]+:|#)/)
    expect(text).not.toContain('gh-dark-mode-only')
  })
})
