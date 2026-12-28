// Fails when an image pins another version than pnpm-lock.yaml's of a package whose binary it ships: Playwright then
// finds no browser, and mongodb-memory-server no mongod.
// Usage: node scripts/checks/image-pins.ts
import { readFileSync } from 'node:fs'

const PINS = [
  { name: 'playwright', file: '.factory/coder/Dockerfile', pattern: /playwright@(\d+\.\d+\.\d+)/g },
  {
    name: 'playwright',
    file: '.github/workflows/screenshots.yml',
    pattern: /mcr\.microsoft\.com\/playwright:v(\d+\.\d+\.\d+)/g,
  },
  {
    name: 'mongodb-memory-server',
    file: '.factory/coder/Dockerfile',
    pattern: /mongodb-memory-server@(\d+\.\d+\.\d+)/g,
  },
]

const lockfile = readFileSync('pnpm-lock.yaml', 'utf8')

const wrong = PINS.flatMap(({ name, file, pattern }) => {
  const locked = lockfile.match(new RegExp(`^ {2}${name}@(\\d+\\.\\d+\\.\\d+):$`, 'm'))?.[1]
  if (locked === undefined) {
    return [`pnpm-lock.yaml locks no ${name}`]
  }
  const pinned = [...readFileSync(file, 'utf8').matchAll(pattern)].map(([, version]) => version)
  if (pinned.length === 0) {
    return [`${file} pins no ${name} version`]
  }
  return pinned
    .filter((version) => version !== locked)
    .map((version) => `${file} pins ${name} ${version}, and pnpm-lock.yaml locks ${locked}: pin the same version`)
})

if (wrong.length > 0) {
  for (const line of wrong) {
    process.stderr.write(`✗ ${line}\n`)
  }
  process.exitCode = 1
} else {
  process.stdout.write("✓ the images pin pnpm-lock.yaml's versions\n")
}
