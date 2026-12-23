// Fails when a demo script could pass while its claim is false, or when demo/README.md does not list a `demo:` command.
// Usage: node scripts/checks/demos.ts
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

const SCRIPTS = 'demo/scripts'
const README = 'demo/README.md'

const sourced = (text: string) => !text.startsWith('#!')
const lax = readdirSync(SCRIPTS, { encoding: 'utf8', recursive: true })
  .filter((name) => name.endsWith('.sh'))
  .map((name) => join(SCRIPTS, name))
  .filter((file) => {
    const text = readFileSync(file, 'utf8')
    return !sourced(text) && !/^set -euo pipefail$/m.test(text)
  })
  .map((file) => `${file}: no \`set -euo pipefail\`: a demo fails by itself when its claim is false`)

const commands: Record<string, string> = JSON.parse(readFileSync('package.json', 'utf8')).scripts
const demos = Object.entries(commands).filter(([name]) => name.startsWith('demo:'))
const readme = readFileSync(README, 'utf8')
const unlisted = demos
  .filter(([name]) => !new RegExp(`${name}(?![\\w-])`).test(readme))
  .map(([name]) => `package.json: \`pnpm ${name}\` is not in ${README}: list it under "What it shows"`)
const missing = demos
  .filter(([, command]) => command.startsWith(SCRIPTS) && !existsSync(command.split(' ')[0] ?? ''))
  .map(([name, command]) => `package.json: \`${name}\` runs ${command}, which does not exist`)

const problems = [...lax, ...unlisted, ...missing]
if (problems.length > 0) {
  process.stderr.write(problems.map((problem) => `✗ ${problem}\n`).join(''))
  process.exitCode = 1
} else {
  process.stdout.write(
    `✓ every demo script stops on an error, and the ${demos.length} demo commands are in ${README}\n`,
  )
}
