import { resolve } from 'node:path'
import { serveFixture } from '../../../packages/viewer/screenshots/fixture-server.ts'

const root = resolve(import.meta.dirname, '../../..')
const served = await serveFixture({
  source: resolve(root, 'fixtures/viewer-run'),
  dist: resolve(root, 'dist/viewer'),
  running: true,
})
console.log(`==> the live attempt, with its badge, on ${served.url} (Ctrl+C to stop)`)
process.on('SIGINT', () => {
  served.close()
  process.exit(0)
})
