import { execFileSync } from 'node:child_process'
import { existsSync, globSync, readFileSync, statSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join, posix, relative } from 'node:path'
import { MERMAID_DIAGRAM, mermaidDiagramsOnly } from '@bernard/viewer/mermaid-diagram'
import type { DefaultTheme, MarkdownRenderer } from 'vitepress'
import { defineConfig } from 'vitepress'
import { withMermaid } from 'vitepress-plugin-mermaid'
import { glossaryTooltips } from './glossary.ts'

const repo = join(import.meta.dirname, '..', '..', '..')
const require = createRequire(import.meta.url)
const factory: { version: string; repository: { url: string } } = JSON.parse(
  readFileSync(join(repo, 'package.json'), 'utf8'),
)
const docs: { devDependencies: Record<string, string> } = JSON.parse(
  readFileSync(join(import.meta.dirname, '..', 'package.json'), 'utf8'),
)
const GITHUB = factory.repository.url.replace(/^git\+/, '').replace(/\.git$/, '')

// The pages whose `# heading` would not tell them apart in the sidebar, or would not fit.
const LABELS: Record<string, string> = {
  'README.md': 'Overview',
  'CONTEXT.md': 'Index',
  'CLAUDE.md': 'Rules for agents',
  'demo/README.md': 'Demo',
}

/** A page's label in the sidebar: its first `# heading`, unless LABELS names it. */
function title(file: string): string {
  return LABELS[file] ?? /^# (.+)$/m.exec(readFileSync(join(repo, file), 'utf8'))?.[1] ?? file
}

const adrs = globSync('docs/adr/*.md', { cwd: repo }).sort()
const idrs = globSync('docs/idr/*.md', { cwd: repo }).sort()

const GLOSSARY = ['docs/glossary/factory-structure.md', 'docs/glossary/pipeline.md', 'docs/glossary/work-units.md']

// The sidebar, and the only markdown files of the repo the site renders: every page sits in one section, and a file
// in none is not a page. The ADRs and the IDRs come from their folders; every other page is listed here, in reading order. A page
// split into several is a group: the sidebar nests its `pages` under it.
type Group = { file: string; pages: string[] }
const SECTIONS: { text: string; files: (string | Group)[] }[] = [
  { text: 'Bernard', files: ['README.md'] },
  {
    text: 'Guides',
    files: [
      'docs/getting-started.md',
      {
        file: 'docs/overlay.md',
        pages: [
          'docs/overlay/pipeline.md',
          'docs/overlay/steps.md',
          'docs/overlay/segments.md',
          'docs/overlay/skills.md',
          'docs/overlay/runner.md',
          'docs/overlay/coder.md',
          'docs/overlay/records.md',
          'docs/overlay/telemetry.md',
          'docs/overlay/forge.md',
          'docs/overlay/tracker.md',
        ],
      },
      {
        file: 'docs/recipes.md',
        pages: [
          'docs/recipes/review-and-skills.md',
          'docs/recipes/graphs.md',
          'docs/recipes/segments.md',
          'docs/recipes/operate.md',
          'docs/recipes/maintenance.md',
        ],
      },
      'docs/pipeline.md',
      'docs/observability.md',
    ],
  },
  {
    text: 'Vocabulary',
    files: ['CONTEXT.md', ...GLOSSARY],
  },
  {
    text: 'Contributing',
    files: [
      'CONTRIBUTING.md',
      'CLAUDE.md',
      'docs/github.md',
      'core/README.md',
      'packages/viewer/README.md',
      'packages/docs/README.md',
      'fixtures/README.md',
      'demo/README.md',
    ],
  },
  ...(idrs.length > 0 ? [{ text: 'Implementation', files: idrs }] : []),
  { text: 'Decisions', files: adrs },
]

const worktrees = execFileSync('git', ['worktree', 'list', '--porcelain'], { cwd: repo, encoding: 'utf8' })
  .split('\n')
  .filter((line) => line.startsWith('worktree '))
  .map((line) => relative(repo, line.slice('worktree '.length)))
  .filter((path) => path !== '' && !path.startsWith('..'))

// The markdown that is never a page: what the factory renders or runs rather than what people read, a feature's
// records, tmp/, where the local runner keeps whole worktrees of this repo, and any other git worktree checked out
// inside the repo, such as one created by hand at its root. The dot folders are never globbed.
const NOT_PAGES = [
  '**/node_modules/**',
  'core/agents/**',
  'core/fragments/**',
  'core/skills/**',
  'demo/app/**',
  'demo/runs/**',
  'docs/features/**',
  'fixtures/*/**',
  'tmp/**',
  ...worktrees.map((path) => `${path}/**`),
]

const pages = new Set(
  SECTIONS.flatMap(({ files }) =>
    files.flatMap((entry) => (typeof entry === 'string' ? entry : [entry.file, ...entry.pages])),
  ),
)

// Warning: a page left out of SECTIONS would build, and every link to it would leave for GitHub.
for (const file of globSync('**/*.md', { cwd: repo, exclude: NOT_PAGES })) {
  if (!pages.has(file)) {
    throw new Error(`${file} is in no section of packages/docs/.vitepress/config.ts, nor in NOT_PAGES`)
  }
}

/** A page's URL from the file it is written in: the README is the home page. */
function link(file: string): string {
  return file === 'README.md' ? '/' : `/${file.replace(/\.md$/, '')}`
}

function sidebarItem(entry: string | Group): DefaultTheme.SidebarItem {
  if (typeof entry !== 'string') {
    return { ...sidebarItem(entry.file), collapsed: true, items: entry.pages.map(sidebarItem) }
  }
  const file = entry
  const adr = /^docs\/adr\/(\d+)-/.exec(file)?.[1]
  return { text: adr ? `${adr} · ${title(file)}` : title(file), link: link(file) }
}

function githubHref({ page, href }: { page: string; href: string }): string | undefined {
  const [path = '', hash] = href.split('#')
  const target = posix.normalize(posix.join(dirname(page), path)).replace(/\/$/, '')
  if (pages.has(target)) {
    return undefined
  }
  if (!existsSync(join(repo, target))) {
    throw new Error(`${page}: the link to ${href} leads nowhere`)
  }
  const kind = statSync(join(repo, target)).isDirectory() ? 'tree' : 'blob'
  return `${GITHUB}/${kind}/v${factory.version}/${target}${hash ? `#${hash}` : ''}`
}

/**
 * The pages are written for GitHub, where a link to any file of the repo opens it. On the site, a link to a page stays
 * on the site; a link to any other file or folder, such as a source file or a skill, opens it on GitHub, as of the
 * version the site documents. A link to nothing fails the build, whatever its extension: VitePress checks only the
 * links that could be pages.
 */
function linksOutsideTheSiteToGithub(md: MarkdownRenderer): void {
  md.core.ruler.push('links-to-github', (state) => {
    const page = String(state.env.relativePath)
    for (const token of state.tokens.flatMap((block) => block.children ?? [])) {
      const href = token.type === 'link_open' ? token.attrGet('href') : null
      if (!href || /^([a-z]+:|#|\/)/i.test(href)) {
        continue
      }
      const rewritten = githubHref({ page, href })
      if (rewritten !== undefined) {
        token.attrSet('href', rewritten)
      }
    }
  })
}

/**
 * The pages never use Vue: a `{{` they quote, in code or in prose, stays text. Unescaped, Vue would read it as an
 * expression, and one it cannot evaluate renders the page blank with the build still green.
 */
function noVueInterpolation(md: MarkdownRenderer): void {
  const text = (content: string) => md.utils.escapeHtml(content).replaceAll('{{', '&#123;&#123;')
  md.renderer.rules.text = (tokens, index) => text(tokens[index]?.content ?? '')
  md.renderer.rules.code_inline = (tokens, index) => `<code>${text(tokens[index]?.content ?? '')}</code>`
}

export default withMermaid(
  defineConfig({
    title: 'Bernard the taktician',
    description: 'An agentic factory: a shared core that each project adapts to its own context.',
    lang: 'en-US',
    srcDir: repo,
    srcExclude: NOT_PAGES,
    rewrites: { 'README.md': 'index.md' },
    // `bernard view` serves the site next to the run viewer, under /docs/ (ADR-0037).
    base: '/docs/',
    outDir: join(repo, 'dist', 'docs'),
    // The guides link the local Coder and the viewer, on localhost.
    ignoreDeadLinks: 'localhostLinks',
    head: [['link', { rel: 'icon', href: '/docs/bernard.svg', type: 'image/svg+xml' }]],
    markdown: {
      config: (md) => {
        glossaryTooltips(md, { repo, pages: GLOSSARY })
        linksOutsideTheSiteToGithub(md)
        noVueInterpolation(md)
      },
    },
    // Mermaid ships CommonJS dependencies that break the page unless Vite bundles them.
    vite: {
      plugins: [
        mermaidDiagramsOnly(MERMAID_DIAGRAM),
        // Warning: VitePress roots Vite at the repo, where pnpm installs none of this package's dependencies, so the dev
        // server could not resolve the ones to pre-bundle and served Mermaid's CommonJS ones raw, which broke every page.
        // The repo's root depends on this package: each one resolves through it, and through Mermaid when it is one of
        // Mermaid's own, which vitepress-plugin-mermaid adds.
        {
          name: 'pre-bundle-from-the-docs-package',
          enforce: 'post',
          config: (config) => {
            config.optimizeDeps ??= {}
            config.optimizeDeps.include = (config.optimizeDeps.include ?? []).map((id) =>
              (id.split('>')[0] ?? '').trim() in docs.devDependencies
                ? `@bernard/docs > ${id}`
                : `@bernard/docs > mermaid > ${id}`,
            )
          },
        },
      ],
      publicDir: join(repo, 'docs', 'assets'),
      server: { port: 5173, strictPort: true, watch: { ignored: worktrees.map((path) => join(repo, path, '**')) } },
      // Warning: a page at the repo's root imports Vue from there, where pnpm installs it only for this package. A
      // second install of Vue at the root could drift from VitePress's and load two copies of it.
      resolve: { alias: [{ find: /^vue($|\/)/, replacement: `${dirname(require.resolve('vue/package.json'))}$1` }] },
      // Warning: with no entries, Vite would scan every HTML file under the repo, a worktree's built site too, which never
      // ends. The include names what to pre-bundle.
      optimizeDeps: { entries: [], include: ['mermaid'] },
      ssr: { noExternal: ['mermaid'] },
      // vitepress-plugin-mermaid imports Mermaid in the app's chunk, which then weighs about 690 kB.
      // Warning: Vite inlines a small image as a data URI, which drops the #gh-*-mode-only fragment custom.css matches.
      build: { chunkSizeWarningLimit: 700, assetsInlineLimit: 0 },
    },
    themeConfig: {
      logo: '/bernard.svg',
      siteTitle: 'Bernard',
      outline: [2, 3],
      search: { provider: 'local' },
      nav: [
        ...SECTIONS.slice(1).map(({ text, files }) => ({
          text,
          link: sidebarItem(files[0] ?? 'README.md').link ?? '/',
        })),
      ],
      sidebar: SECTIONS.map(({ text, files }) => ({
        text,
        collapsed: text === 'Decisions',
        items: files.map(sidebarItem),
      })),
      editLink: { pattern: `${GITHUB}/edit/main/:path`, text: 'Edit this page on GitHub' },
    },
  }),
)
