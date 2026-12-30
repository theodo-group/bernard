import { execFileSync } from 'node:child_process'
import { configDefaults, defineConfig } from 'vitest/config'

// WARNING: on macOS, /usr/bin/git is an xcrun shim that starts the real git in a second process: the tests call the real one.
// WARNING: a tool that listens to git from the machine's global config, as git-ai does, writes in a test's repository after the commit, while the test removes it: the trace it listens to is off.
const env = {
  // biome-ignore lint/style/noProcessEnv: the tests run on the machine's PATH, the real git first
  PATH: `${execFileSync('git', ['--exec-path'], { encoding: 'utf8' }).trim()}:${process.env.PATH}`,
  GIT_TRACE2_EVENT: '0',
}

const explained = 'packages/testing/src/setup/explained-timeouts.ts'

const HANG_MS = 900_000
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
