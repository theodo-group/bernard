import { execFileSync, spawnSync } from 'node:child_process'
import { cpSync, mkdirSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { tempFolder } from '@bernard/testing/temp-folder'
import { describe, expect, it } from 'vitest'
import { z } from 'zod'

const REPO = join(import.meta.dirname, '../../../../..')

const Report = z.object({
  diagnostics: z.array(
    z.object({ message: z.string(), severity: z.string(), location: z.object({ path: z.string() }) }),
  ),
})

interface Rule {
  rule: string
  file: string
  refused: string[]
  accepted: string[]
  says: string
}

const RULES: Rule[] = [
  {
    rule: 'a cast',
    file: 'packages/cli/src/a.ts',
    refused: ['export const a = b as string', 'export const a = b as unknown', 'export const a = <string>b'],
    accepted: ['export const a = [1] as const', "import { b as c } from './b.ts'"],
    says: 'No cast but `as const`',
  },
  {
    rule: 'a return type on an arrow function',
    file: 'packages/cli/src/c.ts',
    refused: [
      'export const a = (b: number): number => b',
      'export const a = async (): Promise<void> => {}',
      'export const a = (b: unknown): b is string => typeof b === "string"',
    ],
    accepted: ['export const a = (b: number) => b', 'export function a(b: number): number {\n  return b\n}'],
    says: 'No return type on an arrow function',
  },
  {
    rule: 'a clock or a random value in a builder',
    file: 'packages/testing/src/a.ts',
    refused: ['export const a = Date.now()', 'export const a = new Date()', 'export const a = Math.random()'],
    accepted: ["export const a = new Date('2026-01-01')"],
    says: 'No clock and no random',
  },
  {
    rule: 'a clock in the orchestrator',
    file: 'packages/orchestrator/src/a.ts',
    refused: ['export const a = Date.now()'],
    accepted: ['export const a = (now: Date) => now'],
    says: 'No clock and no random',
  },
  {
    rule: 'I/O in the orchestrator',
    file: 'packages/orchestrator/src/b.ts',
    refused: [
      "import { readFileSync } from 'node:fs'",
      "export const a = import('node:fs')",
      "export const a = fetch('x')",
    ],
    accepted: ["import { matchesGlob } from 'node:path'"],
    says: 'The orchestrator does no I/O',
  },
  {
    rule: 'a variable read straight off the environment',
    file: 'packages/telemetry/src/b.ts',
    refused: [
      'export const a = process.env.HOME',
      'export const a = process.env.http_proxy',
      'export const a = process?.env.http_proxy',
      "export const a = process.env['HOME']",
      'export const a = env.HOME',
      'export const a = env?.HOME?.trim()',
      'export const a = env[name]',
      'export const a = options.env.HOME',
      'export const { HOME } = env',
      "export const { HOME: a = '', ...rest } = process.env",
      "export const { 'HOME': a } = env",
      'export const {\n  token,\n  HOME,\n} = env',
      'export const { [name]: a } = options.env',
    ],
    accepted: [
      'export const a = readEnv(SPEC, process.env).home',
      'export const { home, url = DEFAULT_URL } = env',
      "export const a = spawn('git', { env: process.env })",
      "export const a = { ...options.env, LC_ALL: 'C' }",
      'export const a = import.meta.env.DEV',
    ],
    says: 'No variable read straight off the environment',
  },
  {
    rule: 'a variable read straight off the environment in a command',
    file: 'packages/cli/src/commands/a.ts',
    refused: ['export const a = process.env.BERNARD_REQUEST'],
    accepted: ['export const a = { env: process.env }'],
    says: 'No variable read straight off the environment',
  },
  {
    rule: 'a process in a unit test',
    file: 'packages/cli/src/a.test.ts',
    refused: ["import { spawn } from 'node:child_process'", "import { spawn } from 'child_process'"],
    accepted: ["import { join } from 'node:path'"],
    says: 'A unit test spawns no process',
  },
  {
    rule: 'a PATH an integration test builds by hand',
    file: 'packages/cli/test/a.int.test.ts',
    refused: [
      "export const a = '/usr/local/bin:/usr/bin:/bin'",
      'export const a = { PATH: `${b}:/usr/bin:/bin` }',
      "vi.stubEnv('PATH', '/usr/bin:/bin')",
    ],
    accepted: [
      'export const a = testEnv({ fakes: [b] })',
      'export const a = `#!/bin/sh\nPATH=/usr/bin:/bin exec tar "$@"`',
    ],
    says: 'A PATH built by hand',
  },
  {
    rule: 'a temporary folder a test makes by hand',
    file: 'packages/telemetry/src/a.test.ts',
    refused: [
      "export const a = mkdtempSync(join(tmpdir(), 'a-'))",
      "export const a = await mkdtemp('a-')",
      "export const a = fs.mkdtempSync('a-')",
    ],
    accepted: ["export const a = tempFolder('a-')"],
    says: 'A temporary folder made by hand',
  },
  {
    rule: 'a sleep in a test',
    file: 'packages/cli/src/d.test.ts',
    refused: [
      'await new Promise((resolve) => setTimeout(resolve, 50))',
      'await new Promise<void>((resolve) => {\n  setTimeout(() => resolve(), 50).unref()\n})',
      'await new Promise((resolve) => globalThis.setTimeout(resolve, 50))',
      'await Promise.race([a, new Promise((_, reject) => setTimeout(reject, 50))])',
      'export const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))',
      "import { setTimeout } from 'node:timers/promises'",
      "import { setTimeout as pause } from 'timers/promises'",
      "import { setImmediate, setTimeout as pause } from 'node:timers/promises'",
      "import { scheduler } from 'node:timers/promises'",
      "import timers from 'node:timers/promises'\nawait timers.setTimeout(50)",
      'export const pause = promisify(setTimeout)',
      "import { sleep } from '#cli/time.ts'",
      'await page.waitForTimeout(50)',
    ],
    accepted: [
      'await untilInMemory(() => a === 1)',
      'await new Promise((resolve) => setImmediate(resolve))',
      "await new Promise((resolve) => child.once('exit', resolve))",
      "import { setImmediate } from 'node:timers/promises'",
      "import timers from 'node:timers/promises'\nvi.spyOn(timers, 'setTimeout')",
      "vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })\nawait vi.advanceTimersByTimeAsync(50)",
      "vi.stubGlobal('setTimeout', setImmediate)",
      'const timer = setTimeout(() => child.kill(), 50)\nclearTimeout(timer)',
      "spawn('sleep', ['3600'])",
      "await page.getByRole('dialog').waitFor()",
      'await waitFor(actor, done, { signal })',
    ],
    says: 'A test waits on an event',
  },
  ...['packages/viewer/test/a.int.test.ts', 'packages/cli/test/helpers/a.ts', 'packages/testing/src/b.ts'].map(
    (file) => ({
      rule: `a sleep in ${file}`,
      file,
      refused: ['await new Promise((resolve) => setTimeout(resolve, 50))'],
      accepted: ['await idle()'],
      says: 'A test waits on an event',
    }),
  ),
  {
    rule: 'a time limit of a test or of a wait',
    file: 'packages/cli/test/b.int.test.ts',
    refused: [
      'await vi.waitFor(() => expect(a).toBe(1))',
      'await vi.waitUntil(() => a === 1, { timeout: 5000 })',
      "it('blocks a ticket', { timeout: 5000 }, async () => {})",
      "it('blocks a ticket', { retry: 1, timeout }, async () => {})",
      "it('blocks a ticket', async () => {}, 5000)",
      "it('blocks a ticket', async () => {}, LIMIT_MS)",
      "it('blocks a ticket', async () => {}, 60 * 1000)",
      'await expect.poll(() => a, { timeout: 500 }).toBe(1)',
      'await waitFor(actor, done, { timeout: 500 })',
      "it.each([1, 2])('blocks ticket %s', { timeout: 5000 }, async () => {})",
      "describe.skipIf(a)('a run', { timeout: LIMIT }, () => {})",
      'beforeAll(async () => {}, 5000)',
    ],
    accepted: [
      "it('blocks a ticket', async () => {})",
      "it('blocks a ticket', { retry: 1 }, async () => {})",
      "it('blocks a ticket', { retry: 1 }, blocks)",
      "it('crashes on the timeout', async () => {\n  await runner.run({ command: 'a', timeout: 5000 })\n})",
      "it.each([{ timeout: 1 }, { timeout: 2 }, 3])('crashes after %s', async () => {})",
      "it.each([['a', { timeout: 1 }, 3]])('crashes on %s', async () => {})",
      'beforeEach(async () => {\n  await run({ timeout: 5000 })\n})',
      "await page.getByRole('dialog').waitFor()",
      'await expect.poll(() => a).toBe(1)',
    ],
    says: 'A test has no time limit of its own',
  },
  {
    rule: 'no sleep in production code',
    file: 'packages/cli/src/e.ts',
    refused: [],
    accepted: ["import { sleep } from '#cli/time.ts'", 'await new Promise((resolve) => setTimeout(resolve, 50))'],
    says: 'A test waits on an event',
  },
  {
    rule: 'a title that names the function under test',
    file: 'packages/cli/src/b.test.ts',
    refused: [
      "it('should block', () => {})",
      "it('gateOf returns the gate', () => {})",
      "it('gate() works', () => {})",
      "it.each([1])('should block %s', () => {})",
      "it('should block', { timeout: 1 }, () => {})",
    ],
    accepted: ["it('blocks a ticket whose step asks a question', () => {})", "it('shows GitHub', () => {})"],
    says: 'A title states a behaviour',
  },
  {
    rule: 'the syntax of one harness in a core prompt',
    file: 'packages/contracts/src/core/prompts/a.ts',
    refused: [
      'export const a = `Run $ARGUMENTS.`',
      `export const a = \`See \\\${CLAUDE_DIR}.\``,
      'export const a = `!\\`ls\\``',
    ],
    accepted: ['export const a = `Read it!`'],
    says: 'A core prompt runs on every harness',
  },
  {
    rule: 'an external tool in a core prompt',
    file: 'packages/contracts/src/core/prompts/b.ts',
    refused: ['export const a = `Open it on GitHub.`', "export const a = 'Read CLAUDE.md.'"],
    accepted: ['export const a = `Open it on the forge.`', '// GitHub cuts nothing.'],
    says: 'The core names no external tool',
  },
  {
    rule: 'a keyframe that repaints',
    file: 'packages/viewer/src/a.css',
    refused: ['@keyframes a { to { width: 1px; } }'],
    accepted: ['@keyframes a { to { transform: none; opacity: 1; } }', '.a { width: 1px; }'],
    says: 'Keyframes animate',
  },
  {
    rule: 'a transition that lays out',
    file: 'packages/viewer/src/b.css',
    refused: [
      '.a { transition: width 1s; }',
      '.a { transition: opacity 1s, height 1s; }',
      '.a { transition: all 1s; }',
    ],
    accepted: [
      '.a { transition: transform 1s cubic-bezier(0.2, 0.7, 0.3, 1), box-shadow 1s; }',
      '.a { transition: color 1s; }',
    ],
    says: 'A transition moves',
  },
  {
    rule: 'a Tailwind transition that lays out',
    file: 'packages/viewer/src/a.tsx',
    refused: ['export const A = () => <p className="flex transition-all" />', 'export const a = `transition-[width]`'],
    accepted: ['export const A = () => <p className="transition-colors hover:transition-shadow" />'],
    says: 'A transition moves',
  },
  ...['harness-claude-code', 'harness-copilot', 'harness-pi'].map((harness) => ({
    rule: `the CLI or another harness in ${harness}`,
    file: `packages/${harness}/src/a.ts`,
    refused: ['cli', 'harness-claude-code', 'harness-copilot', 'harness-pi']
      .filter((name) => name !== harness)
      .map((name) => `import { a } from '@bernard/${name}/a'`),
    accepted: ["import { a } from '@bernard/render/render'"],
    says: 'A harness stands alone',
  })),
  {
    rule: 'the CLI in the viewer',
    file: 'packages/viewer/server/a.ts',
    refused: ["import { a } from '@bernard/cli/a'"],
    accepted: ["import { a } from '@bernard/telemetry/a'"],
    says: 'The viewer never imports the CLI',
  },
  {
    rule: 'a relative import that climbs in the viewer',
    file: 'packages/viewer/src/run/a.ts',
    refused: ["import { a } from '../format.ts'", "import { a } from '../../shared/api.ts'"],
    accepted: ["import { a } from './b.ts'", "import { a } from '#viewer/src/format.ts'"],
    says: 'Import another folder of the package through #viewer/',
  },
]

const nth = (file: string, name: string) =>
  join(dirname(file), file.slice(dirname(file).length + 1).replace(/^\w+/, name))

function lintOf(rules: Rule[]) {
  const root = tempFolder('lint-rules-')
  execFileSync('git', ['init', '-q', root])
  cpSync(join(REPO, 'biome.json'), join(root, 'biome.json'))
  cpSync(join(REPO, 'scripts/biome'), join(root, 'scripts/biome'), { recursive: true })
  const written = rules.flatMap((rule, index) =>
    [...rule.refused, ...rule.accepted].map((text, position) => {
      const file = nth(rule.file, `r${index}n${position}`)
      mkdirSync(dirname(join(root, file)), { recursive: true })
      writeFileSync(join(root, file), `${text}\n`)
      return { file, text, rule }
    }),
  )
  const { stdout } = spawnSync(
    join(REPO, 'node_modules/.bin/biome'),
    ['lint', '--reporter=json', '--max-diagnostics=none', 'packages'],
    { cwd: root, encoding: 'utf8' },
  )
  const { diagnostics } = Report.parse(JSON.parse(stdout.slice(stdout.indexOf('{'))))
  return { written, diagnostics }
}

describe('the lint rules of this repo', () => {
  const { written, diagnostics } = lintOf(RULES)
  const errorsOf = (file: string) =>
    diagnostics.filter(({ location, severity }) => location.path === file && severity === 'error').map((d) => d.message)

  it.each(RULES)('refuse $rule', (rule) => {
    const missed = written.filter(
      ({ file, text, rule: of }) =>
        of === rule && rule.refused.includes(text) && !errorsOf(file).some((message) => message.includes(rule.says)),
    )
    const wrong = written.filter(
      ({ file, text, rule: of }) =>
        of === rule && rule.accepted.includes(text) && errorsOf(file).some((message) => message.includes(rule.says)),
    )

    expect({ missed: missed.map(({ text }) => text), wrong: wrong.map(({ text }) => text) }).toEqual({
      missed: [],
      wrong: [],
    })
  })

  // Warning: Biome reports a plugin it cannot run, such as one whose regex does not parse, as information, and passes.
  it('all run', () => {
    expect(diagnostics.filter(({ message }) => message.includes('errored'))).toEqual([])
  })
})
