import { chromium } from 'playwright'

const hasChromium = await chromium
  .launch()
  .then((browser) => browser.close().then(() => true))
  .catch(() => false)

// biome-ignore lint/style/noProcessEnv: CI and the workspace image set it so a missing Chromium fails instead of skipping
export const skipsBrowserTests = !hasChromium && !process.env.REQUIRE_CHROMIUM
