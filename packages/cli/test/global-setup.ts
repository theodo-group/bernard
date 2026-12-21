import { build } from 'tsdown'

// WARNING: builds into dist/ without cleaning it, so a test run keeps the dist/viewer and dist/docs of `pnpm build`.
export async function setup() {
  await build({ clean: false, dts: false, logLevel: 'warn' })
}
