import { execFileSync } from 'node:child_process'
import { configDefaults, defineConfig } from 'vitest/config'

// WARNING: on macOS, /usr/bin/git is an xcrun shim that starts the real git in a second process: the tests call the real one.
const env = {
  // biome-ignore lint/style/noProcessEnv: the tests run on the machine's PATH, the real git first
  PATH: `${execFileSync('git', ['--exec-path'], { encoding: 'utf8' }).trim()}:${process.env.PATH}`,
  // WARNING: a tool the machine's git config sends its trace to, such as git-ai, writes in the repositories of the tests, and makes again a working copy they deleted.
  GIT_TRACE2_EVENT: '0',
}

const explained = 'packages/testing/src/setup/explained-timeouts.ts'

const HANG_MS = 720_000
const limits = {
  testTimeout: HANG_MS,
  hookTimeout: HANG_MS,
  // WARNING: below the test's own limit, so that a poll that never holds fails with its assertion rather than with the test's timeout.
  expect: { poll: { timeout: HANG_MS / 2 } },
}

export default defineConfig({
  test: {
    fsModuleCache: true,
    projects: [
      {
        test: {
          name: 'unit',
          env,
          dir: 'packages',
          exclude: [...configDefaults.exclude, '**/*.int.test.ts'],
          // WARNING: the files of a worker share their modules: a test that changes the state of a module changes it for the files after it.
          isolate: false,
          setupFiles: [explained],
          ...limits,
        },
      },
      {
        test: {
          name: 'int',
          env,
          dir: 'packages',
          include: ['**/*.int.test.ts'],
          setupFiles: [explained, 'packages/cli/test/block-tools.ts'],
          globalSetup: ['packages/cli/test/global-setup.ts'],
          ...limits,
          // WARNING: each test of a concurrent suite spawns git and shells while the other files run in their workers: more at once only slows each one past its timeout.
          maxConcurrency: 3,
          maxWorkers: 3,
        },
      },
    ],
  },
})
