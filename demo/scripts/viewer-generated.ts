import { createRequire } from 'node:module'
import { resolve } from 'node:path'
import type { BrowserType } from 'playwright'
import { serveFixture } from '../../packages/viewer/screenshots/fixture-server.ts'

const TIMEOUT_MS = 15_000
const root = resolve(import.meta.dirname, '../..')
// Warning: playwright is a dependency of the viewer only, so it is resolved from there.
const { chromium }: { chromium: BrowserType } = createRequire(resolve(root, 'packages/viewer/package.json'))(
  'playwright',
)
const [shot = resolve(root, 'demo/.state/viewer-generated.png')] = process.argv.slice(2)

function expect(what: string, holds: boolean) {
  if (!holds) {
    throw new Error(`expected ${what}`)
  }
}

const served = await serveFixture({ source: resolve(root, 'fixtures/viewer-run'), dist: resolve(root, 'dist/viewer') })
const browser = await chromium.launch()
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 } })
  await page.goto(served.url)
  const feature = page.getByRole('textbox', { name: 'Feature' })
  const fresh = page.getByRole('checkbox', { name: 'Repartir de zéro' })
  const launch = page.getByRole('button', { name: 'Lancer' })
  await feature.waitFor({ timeout: TIMEOUT_MS })
  console.log('==> Nouveau run on the feature pipeline: Feature is required, Lancer waits for it')
  expect('Feature enabled on feature', !(await feature.isDisabled()))
  expect('Lancer disabled with no feature on feature', await launch.isDisabled())

  console.log('==> picking maintenance, whose feature Bernard generates')
  await page.getByRole('button', { name: /Pipeline/ }).click({ timeout: TIMEOUT_MS })
  await page.getByRole('option', { name: 'maintenance' }).click({ timeout: TIMEOUT_MS })
  await page.locator('input[placeholder="généré par Bernard"]:disabled').waitFor({ timeout: TIMEOUT_MS })
  const placeholder = await feature.getAttribute('placeholder')
  console.log(`    Feature: disabled, "${placeholder}"`)
  console.log(`    Repartir de zéro: ${(await fresh.isDisabled()) ? 'disabled' : 'enabled'}`)
  console.log(`    Lancer: ${(await launch.isDisabled()) ? 'disabled' : 'enabled'}`)
  expect('Feature disabled on maintenance', await feature.isDisabled())
  expect('the placeholder généré par Bernard', placeholder === 'généré par Bernard')
  expect('Repartir de zéro disabled on maintenance', await fresh.isDisabled())
  expect('Lancer enabled on maintenance with no feature', !(await launch.isDisabled()))
  await page.getByRole('listbox').waitFor({ state: 'detached', timeout: TIMEOUT_MS })
  await page.locator('form').screenshot({ path: shot })
  console.log(`==> the Nouveau run form with maintenance picked: ${shot}`)
} finally {
  await browser.close()
  served.close()
}
