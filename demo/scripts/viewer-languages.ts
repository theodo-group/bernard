import { createRequire } from 'node:module'
import { resolve } from 'node:path'
import type { Browser, BrowserType, Page } from 'playwright'
import { serveFixture } from '../../packages/viewer/screenshots/fixture-server.ts'

const TIMEOUT_MS = 15_000
const root = resolve(import.meta.dirname, '../..')
// Warning: playwright is a dependency of the viewer only, so it is resolved from there.
const { chromium }: { chromium: BrowserType } = createRequire(resolve(root, 'packages/viewer/package.json'))(
  'playwright',
)
const [shots = resolve(root, 'demo/.state')] = process.argv.slice(2)

const ROUTE = '/features/expense-reports'
const FRENCH = { language: 'fr', card: 'Reprises', label: 'démarré', started: '03/11/2026 14:10' }
const ENGLISH = { language: 'en', card: 'Resumes', label: 'started', started: '11/3/26, 2:10 PM' }
type Shown = typeof FRENCH & { where: string }

const failures: string[] = []

function claim(what: string, holds: boolean) {
  console.log(`${holds ? 'ok  ' : 'FAIL'} ${what}`)
  if (!holds) {
    failures.push(what)
  }
}

async function open(browser: Browser, { url, locale }: { url: string; locale: string }) {
  const page = await browser.newPage({ locale, timezoneId: 'UTC', viewport: { width: 1280, height: 800 } })
  await page.goto(`${url}${ROUTE}`)
  return page
}

const startedOf = (page: Page, label: string) =>
  page.evaluate(
    (term) =>
      [...document.querySelectorAll('dt')].find((dt) => dt.textContent === term)?.nextElementSibling?.textContent,
    label,
  )

async function claimShown(page: Page, { where, ...shown }: Shown) {
  const card = page.getByText(shown.card, { exact: true })
  const drawn = await card
    .first()
    .waitFor({ timeout: TIMEOUT_MS })
    .then(() => true)
    .catch(() => false)
  claim(`${where}: the ${shown.card} card`, drawn)
  claim(
    `${where}: <html lang="${shown.language}">`,
    (await page.evaluate(() => document.documentElement.lang)) === shown.language,
  )
  const started = await startedOf(page, shown.label)
  claim(`${where}: ${shown.label} ${started ?? 'nothing'}, expected ${shown.started}`, started === shown.started)
}

// Warning: Playwright's click scrolls a sticky header to its place in the flow, the top of the page: the mouse clicks where the switch shows.
async function switchTo(page: Page, name: 'English' | 'Français') {
  const box = await page.getByRole('radio', { name }).boundingBox({ timeout: TIMEOUT_MS })
  if (box === null) {
    throw new Error(`the ${name} switch is not shown`)
  }
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2)
}

const served = await serveFixture({ source: resolve(root, 'fixtures/viewer-run'), dist: resolve(root, 'dist/viewer') })
const browser = await chromium.launch()
try {
  console.log(`==> a browser that reads Canadian French (fr-CA) opens ${ROUTE}`)
  const french = await open(browser, { url: served.url, locale: 'fr-CA' })
  await claimShown(french, { ...FRENCH, where: 'fr-CA' })
  await french.screenshot({ path: resolve(shots, 'viewer-languages-fr.png') })

  console.log(`==> a browser that reads German (de-DE), a language the viewer does not speak, opens ${ROUTE}`)
  const page = await open(browser, { url: served.url, locale: 'de-DE' })
  await claimShown(page, { ...ENGLISH, where: 'de-DE' })
  await page.screenshot({ path: resolve(shots, 'viewer-languages-en.png') })

  console.log('==> FR in the header')
  const before = page.url()
  await page.evaluate(() => Reflect.set(window, 'kept', true))
  await switchTo(page, 'Français')
  await claimShown(page, { ...FRENCH, where: 'after the switch' })
  claim(`after the switch: still on ${before}`, page.url() === before)
  claim(
    'after the switch: the page was not reloaded',
    (await page.evaluate(() => Reflect.get(window, 'kept'))) === true,
  )

  console.log('==> a reload')
  await page.reload()
  await claimShown(page, { ...FRENCH, where: 'after the reload' })
  claim('after the reload: FR stays picked', await page.getByRole('radio', { name: 'Français' }).isChecked())
  console.log(`==> shots: ${resolve(shots, 'viewer-languages-fr.png')}, ${resolve(shots, 'viewer-languages-en.png')}`)
} finally {
  await browser.close()
  served.close()
}

if (failures.length > 0) {
  console.error(`✗ ${failures.length} claim(s) false: ${failures.join('; ')}`)
  process.exitCode = 1
}
