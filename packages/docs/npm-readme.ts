import { existsSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { dirname, join, posix } from 'node:path'

const ASSETS = 'docs/assets/'
const MARKDOWN_TARGET = /(!?)\[([^\]]*)\]\(([^)\s]+)([^)]*)\)/g
const HTML_TARGET = /\b(src|href)="([^"]+)"/g

type Package = { name: string; version: string; github: string }

function isRelative(target: string): boolean {
  return !/^([a-z]+:|#|\/)/i.test(target)
}

export function npmReadme(text: string, { repo, pkg }: { repo: string; pkg: Package }): string {
  const resolve = (target: string): { path: string; hash: string } => {
    const [path = '', hash] = target.split('#')
    const resolved = posix.normalize(path).replace(/^\.\//, '').replace(/\/$/, '')
    if (!existsSync(join(repo, resolved))) {
      throw new Error(`README.md: ${target} leads nowhere`)
    }
    return { path: resolved, hash: hash ? `#${hash}` : '' }
  }
  const image = (target: string): string => {
    const { path } = resolve(target)
    if (!path.startsWith(ASSETS)) {
      throw new Error(`README.md: the image ${target} is not in ${ASSETS}, which the package ships in dist/docs/`)
    }
    return `https://cdn.jsdelivr.net/npm/${pkg.name}@${pkg.version}/dist/docs/${path.slice(ASSETS.length)}`
  }
  const link = (target: string): string => {
    const { path, hash } = resolve(target)
    const kind = statSync(join(repo, path)).isDirectory() ? 'tree' : 'blob'
    return `${pkg.github}/${kind}/v${pkg.version}/${path}${hash}`
  }

  return (
    text
      .split('\n')
      .filter((line) => !line.includes('#gh-dark-mode-only)'))
      .join('\n')
      .replaceAll('#gh-light-mode-only)', ')')
      // biome-ignore lint/complexity/useMaxParams: String.replace fixes this signature
      .replace(MARKDOWN_TARGET, (match, bang: string, label: string, target: string, title: string) => {
        if (!isRelative(target)) {
          return match
        }
        return `${bang}[${label}](${bang ? image(target) : link(target)}${title})`
      })
      // biome-ignore lint/complexity/useMaxParams: String.replace fixes this signature
      .replace(HTML_TARGET, (match, attribute: string, target: string) => {
        if (!isRelative(target)) {
          return match
        }
        return `${attribute}="${attribute === 'src' ? image(target) : link(target)}"`
      })
  )
}

if (process.argv[1] === import.meta.filename) {
  const repo = join(dirname(import.meta.filename), '..', '..')
  const manifest: { name: string; version: string; repository: { url: string } } = JSON.parse(
    readFileSync(join(repo, 'package.json'), 'utf8'),
  )
  const github = manifest.repository.url.replace(/^git\+/, '').replace(/\.git$/, '')
  const readme = join(repo, 'README.md')
  writeFileSync(readme, npmReadme(readFileSync(readme, 'utf8'), { repo, pkg: { ...manifest, github } }))
  process.stdout.write(`✓ README.md rewritten for npm, at ${manifest.name}@${manifest.version}\n`)
}
