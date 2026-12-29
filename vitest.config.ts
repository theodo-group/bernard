import { execFileSync } from 'node:child_process'
import { configDefaults, defineConfig } from 'vitest/config'

// WARNING: on macOS, /usr/bin/git is an xcrun shim that starts the real git in a second process: the tests call the real one.
// biome-ignore lint/style/noProcessEnv: the tests run on the machine's PATH, the real git first
const env = { PATH: `${execFileSync('git', ['--exec-path'], { encoding: 'utf8' }).trim()}:${process.env.PATH}` }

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
        },
      },
      {
        test: {
          name: 'int',
          env,
          dir: 'packages',
          include: ['**/*.int.test.ts'],
          setupFiles: ['packages/cli/test/block-tools.ts'],
          globalSetup: ['packages/cli/test/global-setup.ts'],
          testTimeout: 180_000,
          // WARNING: each test of a concurrent suite spawns git and shells while the other files run in their workers: more at once only slows each one past its timeout.
          maxConcurrency: 3,
          maxWorkers: 3,
        },
      },
    ],
  },
})
