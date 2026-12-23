import { mkdirSync, mkdtempSync, readFileSync, rmSync, utimesSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { type BuildInputs, changedSinceBuild, recordBuildInputs } from '#viewer/build-inputs.ts'

const aRepo = (files: Record<string, string>) => {
  const root = mkdtempSync(join(tmpdir(), 'bernard-build-inputs-'))
  write(root, files)
  return root
}

const write = (root: string, files: Record<string, string>) => {
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(dirname(join(root, path)), { recursive: true })
    writeFileSync(join(root, path), text)
  }
}

const recorded = ({ file }: BuildInputs) => Object.keys(JSON.parse(readFileSync(file, 'utf8')))

const built = (root: string, modules: string[]): BuildInputs => {
  const inputs = { root, file: join(root, 'dist/viewer-inputs.json') }
  recordBuildInputs(inputs).writeBundle.call({
    getModuleIds: () => modules.map((path) => (path.startsWith('\0') ? path : join(root, path))),
  })
  return inputs
}

describe('the files a build of the viewer records', () => {
  it('are the modules of the repo it bundled, without packages, virtual modules or queries', () => {
    const root = aRepo({ 'src/page.tsx': 'page', 'src/index.css': 'body {}', 'node_modules/react/index.js': 'react' })

    const inputs = built(root, [
      'src/page.tsx',
      'src/index.css?direct',
      'node_modules/react/index.js',
      '\0vite/modulepreload-polyfill.js',
    ])

    expect(recorded(inputs)).toEqual(['src/index.css', 'src/page.tsx'])
  })

  it('hold the stylesheets a stylesheet imports, which the build inlines', () => {
    const root = aRepo({
      'src/index.css': '@import "tailwindcss";\n@import "./theme.css";',
      'src/theme.css': "@import '../shared/colors.css';",
      'shared/colors.css': ':root {}',
    })

    expect(recorded(built(root, ['src/index.css']))).toEqual(['shared/colors.css', 'src/index.css', 'src/theme.css'])
  })
})

describe('a viewer built from source', () => {
  it('is up to date while the files it was built from keep their content, whatever their dates', () => {
    const root = aRepo({ 'src/page.tsx': 'page' })
    const inputs = built(root, ['src/page.tsx'])

    utimesSync(join(root, 'src/page.tsx'), new Date(), new Date(Date.now() + 60_000))

    expect(changedSinceBuild(inputs)).toBeUndefined()
  })

  it('names a file it was built from whose content changed since', () => {
    const root = aRepo({ 'src/page.tsx': 'page', 'contracts/trace.ts': 'v1' })
    const inputs = built(root, ['src/page.tsx', 'contracts/trace.ts'])

    write(root, { 'contracts/trace.ts': 'v2' })

    expect(changedSinceBuild(inputs)).toBe('contracts/trace.ts')
  })

  it('names a file it was built from that is gone since', () => {
    const root = aRepo({ 'src/page.tsx': 'page', 'src/gone.ts': 'gone' })
    const inputs = built(root, ['src/page.tsx', 'src/gone.ts'])

    rmSync(join(root, 'src/gone.ts'))

    expect(changedSinceBuild(inputs)).toBe('src/gone.ts')
  })

  it('ignores a file it was not built from, such as a test', () => {
    const root = aRepo({ 'src/page.tsx': 'page', 'src/page.test.tsx': 'v1' })
    const inputs = built(root, ['src/page.tsx'])

    write(root, { 'src/page.test.tsx': 'v2' })

    expect(changedSinceBuild(inputs)).toBeUndefined()
  })
})
