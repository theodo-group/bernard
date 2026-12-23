// Fails when a test is not where its kind goes: a unit test beside its source, an integration test in its package's test/ folder.
// Usage: node scripts/checks/layout/test-places.ts
import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { basename } from 'node:path'

const tests = execFileSync('git', ['ls-files', '--cached', '--others', '--exclude-standard', 'packages'], {
  encoding: 'utf8',
})
  .split('\n')
  .filter((file) => /\.test\.tsx?$/.test(file) && existsSync(file) && !/^packages\/[^/]+\/test\//.test(file))

const problems = tests.flatMap((test) => {
  if (/\.int\.test\.tsx?$/.test(test)) {
    return [`${test}: an integration test goes in the test/ folder of its package, named after the behaviour`]
  }
  const stem = test.replace(/\.test\.tsx?$/, '')
  const source = [`${stem}.ts`, `${stem}.tsx`].find((file) => existsSync(file))
  if (source === undefined) {
    return [
      `${test}: no source of that name beside it. Name it after its source, or move it to test/, named after the behaviour`,
    ]
  }
  const subject = `./${basename(source)}`
  return readFileSync(test, 'utf8').includes(`'${subject}'`)
    ? []
    : [
        `${test}: it does not import its subject as '${subject}'. A test of several files goes in test/, named after the behaviour`,
      ]
})

if (problems.length > 0) {
  process.stderr.write(problems.map((problem) => `✗ ${problem}\n`).join(''))
  process.exitCode = 1
} else {
  process.stdout.write(
    `✓ the ${tests.length} tests beside a source import it, and every integration test is in test/\n`,
  )
}
