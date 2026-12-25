import assert from 'node:assert/strict'
import { resolve } from 'node:path'
import { chromium } from 'playwright'
import { createServer, preview } from 'vite'
import { load } from 'cheerio'
import { exerciseNested } from './nested.js'
import { exerciseControl } from './navigation-controls.js'
import { exerciseDOM, exerciseDomControl } from './dom-ownership.js'
import { exerciseBrowserNavigation, exerciseDefaultControl, exerciseDirectSubmission } from './browser-defaults.js'

const executablePath = process.env.PLAYWRIGHT_EXECUTABLE_PATH
const browser = await chromium.launch({ executablePath }).catch(error => {
  if (executablePath || !error.message.includes("Executable doesn't exist")) throw error
  return chromium.launch({ channel: 'chrome' })
})

async function check(app, built) {
  const root = resolve(app)
  const server = built
    ? await preview({ root, preview: { port: 0 } })
    : await createServer({ root, server: { port: 0 } }).then(s => s.listen())
  const page = await browser.newPage()
  page.setDefaultTimeout(15000)
  const errors = []
  page.on('pageerror', error => errors.push(error.message))
  page.on('console', message => {
    if (message.type() === 'error') errors.push(message.text().slice(0, 160))
  })
  try {
    if (app === 'host' && !built) {
      await exerciseControl(browser, server.resolvedUrls.local[0])
      await exerciseDefaultControl(browser, server.resolvedUrls.local[0])
      await exerciseDomControl(browser, server.resolvedUrls.local[0])
    }
    if (app === 'host') {
      await exerciseBrowserNavigation(page, server.resolvedUrls.local[0])
      await exerciseDOM(browser, server.resolvedUrls.local[0])
      if (built) for (const fallback of [false, true]) await exerciseDirectSubmission(browser, server.resolvedUrls.local[0], fallback)
    }
    if (app === 'host') await exerciseNested(page, server.resolvedUrls.local[0])
    const response = await page.goto(server.resolvedUrls.local[0])
    assert.equal(response.status(), 200)
    if (built && app !== 'host') {
      const $ = load(await response.text())
      assert.equal($('script[type=module][entry]').length, 1)
    }
    if (app === 'host') {
      await page.locator('#status[data-state=ready]').waitFor()
      assert.equal(await page.locator('[data-report=plugin]').count(), 3)
      if (!built) {
        const paths = await page.evaluate(() => performance.getEntriesByType('resource')
          .map(item => new URL(item.name).pathname))
        assert.ok(paths.includes('/apps/theme/src/main.ts'))
        assert.ok(paths.includes('/apps/plugin/src/main.tsx'))
      }
    } else {
      await page.locator('[data-report=' + app + ']').waitFor({ state: 'attached' })
      assert.equal(await page.locator('.native-open').count(), 1)
      assert.match(await page.locator('body').innerText(), /独立开发/)
    }
    const panels = app === 'host' ? 2 : 1
    for (let i = 0; i < panels; i++) await page.locator('.native-open').nth(i).click()
    await page.waitForFunction(n => document.querySelectorAll('.native-box[data-worker]').length === n, panels)
    assert.equal(await page.locator('.native-bars i').count(), 24 * panels)
    if (app !== 'theme') {
      await page.locator('button.files').first().click()
      await page.locator('[data-chunk]').first().waitFor()
    }
    if (app === 'host') {
      await page.locator('#duplicate').click()
      await page.locator('[data-report=plugin]').nth(3).waitFor()
      await page.locator('#account').click()
      await page.waitForFunction(() => document.querySelector('#session').textContent.includes('账号 B')
        && document.querySelector('#status').dataset.state === 'ready')
      assert.equal(await page.locator('[data-report=plugin]').count(), 3)
      // Vue's development-only DevTools replay task runs 3 seconds after mount.
      if (!built) await page.waitForTimeout(3200)
    }
    assert.deepEqual(errors, [])
    console.log('PASS', built ? 'preview' : 'dev', app)
  } finally {
    await page.close()
    await server.close()
  }
}

try {
  for (const built of [false, true]) {
    for (const app of ['host', 'theme', 'plugin']) await check(app, built)
  }
} finally {
  await browser.close()
}
