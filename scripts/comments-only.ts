// Exits with 0 when the change since a base revision holds nothing but comments, formatting and Markdown that no code reads, with 1 otherwise.
// Usage: node scripts/comments-only.ts <base-ref>
import { execFileSync } from 'node:child_process'
import { parseSync } from 'oxc-parser'

// `bernard sync` renders these folders: their Markdown and their comments are code.
const RENDERED = /^(core|\.claude|fixtures)\//
const DOCS = /\.md$|^(LICENSE|NOTICE)$/
const SCRIPT = /\.(ts|tsx|mjs|js)$/
// A comment a tool reads changes what the code does.
const PRAGMA = /@vite|@vitest|@jsx|[@#]__|sourceMappingURL/

const base = process.argv[2]
if (base === undefined) {
  process.stderr.write('Usage: node scripts/comments-only.ts <base-ref>\n')
  process.exit(2)
}

const git = (...args: string[]) => execFileSync('git', args, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 })

const codeOf = (file: string, revision: string) => {
  const { program, comments, errors } = parseSync(file, git('show', `${revision}:${file}`))
  if (errors.length > 0) {
    throw new Error(`${file} does not parse at ${revision}`)
  }
  const pragmas = comments.map(({ value }) => value).filter((value) => PRAGMA.test(value))
  return JSON.stringify([program, pragmas], (key, value) => {
    if (key === 'start' || key === 'end') {
      return
    }
    return typeof value === 'bigint' ? String(value) : value
  })
}

const isCode = (line: string) => {
  const [meta = '', file = ''] = line.split('\t')
  const [oldMode, newMode, , , status] = meta.slice(1).split(' ')
  if (RENDERED.test(file)) {
    return true
  }
  if (DOCS.test(file)) {
    return false
  }
  if (status !== 'M' || oldMode !== newMode || !SCRIPT.test(file)) {
    return true
  }
  return codeOf(file, base) !== codeOf(file, 'HEAD')
}

const changed = git('diff', '--raw', '--no-renames', base, 'HEAD').split('\n').filter(Boolean)
const code = changed.find(isCode)
if (code === undefined) {
  process.stdout.write('✓ the change holds no code\n')
} else {
  process.stdout.write(`✗ the change holds code: ${code.split('\t')[1]}\n`)
  process.exitCode = 1
}
