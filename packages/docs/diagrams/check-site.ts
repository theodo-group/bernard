import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

export function checkHomePage(html: string): string[] {
  return ['light', 'dark'].flatMap((theme) => {
    const sources = [...html.matchAll(new RegExp(`src="([^"]*-${theme}[^"]*\\.svg[^"]*)"`, 'g'))].map(
      (match) => match[1] ?? '',
    )
    if (sources.length === 0) {
      return [`index.html: no ${theme} diagram`]
    }
    return sources
      .filter((src) => !src.endsWith(`.svg#gh-${theme}-mode-only`))
      .map((src) => `index.html: the ${theme} diagram ${src} lost its #gh-${theme}-mode-only fragment`)
  })
}

if (process.argv[1] === import.meta.filename) {
  const home = join(import.meta.dirname, '..', '..', '..', 'dist', 'docs', 'index.html')
  const problems = existsSync(home)
    ? checkHomePage(readFileSync(home, 'utf8'))
    : [`${home} does not exist: build the site first`]
  if (problems.length > 0) {
    process.stderr.write(`${problems.join('\n')}\n`)
    process.exit(1)
  }
  process.stdout.write("✓ the built home page keeps its diagrams' light and dark fragments\n")
}
