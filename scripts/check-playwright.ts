// Fails when an image that ships Chromium pins another Playwright than pnpm-lock.yaml's: Playwright then finds no browser.
// Usage: node scripts/check-playwright.ts
import { readFileSync } from 'node:fs'

const PINS = [
  { file: '.factory/coder/Dockerfile', pattern: /playwright@(\d+\.\d+\.\d+)/g },
  { file: '.github/workflows/screenshots.yml', pattern: /mcr\.microsoft\.com\/playwright:v(\d+\.\d+\.\d+)/g },
]

const locked = readFileSync('pnpm-lock.yaml', 'utf8').match(/^ {2}playwright@(\d+\.\d+\.\d+):$/m)?.[1]
if (locked === undefined) {
  process.stderr.write('✗ pnpm-lock.yaml locks no playwright\n')
  process.exit(2)
}

const wrong = PINS.flatMap(({ file, pattern }) => {
  const pinned = [...readFileSync(file, 'utf8').matchAll(pattern)].map(([, version]) => version)
  if (pinned.length === 0) {
    return [`${file} pins no Playwright version`]
  }
  return pinned.filter((version) => version !== locked).map((version) => `${file} pins Playwright ${version}`)
})

if (wrong.length > 0) {
  for (const line of wrong) {
    process.stderr.write(`✗ ${line}\n`)
  }
  process.stderr.write(`pnpm-lock.yaml locks Playwright ${locked}: pin the same version.\n`)
  process.exitCode = 1
} else {
  process.stdout.write(`✓ the images pin pnpm-lock.yaml's Playwright, ${locked}\n`)
}
