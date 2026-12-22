import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { build } from 'tsdown'

// WARNING: builds into dist/ without cleaning it, so a test run keeps the dist/docs of `pnpm build`, and the page another test run or `bernard view` serves.
export async function setup() {
  await Promise.all([
    build({ clean: false, dts: false, logLevel: 'warn' }),
    // WARNING: vitest sets NODE_ENV to test, with which Vite would build the page with its development tools.
    promisify(execFile)('pnpm', ['--filter', '@bernard/viewer', 'build', '--no-emptyOutDir'], {
      // biome-ignore lint/style/noProcessEnv: the build runs on the machine's PATH
      env: { ...process.env, NODE_ENV: 'production' },
    }),
  ])
}
