import assert from 'node:assert/strict'
import { once } from 'node:events'
import { channel } from 'node:diagnostics_channel'
import { chromium } from 'playwright'
import { labServer } from '../server/main.ts'
import { packageBase, validateCatalog } from '../shared/catalog.ts'
import { exerciseNative, fontCollision } from './native-browser.js'
import { exerciseNested } from './nested.js'
import { exerciseBrowserNavigation } from './browser-defaults.js'
import { exerciseDOM } from './dom-ownership.js'

const live = process.argv.includes('--live')
const executablePath = process.env.PLAYWRIGHT_EXECUTABLE_PATH
const browser = await chromium.launch({ executablePath }).catch(error => {
  if (executablePath || !error.message.includes("Executable doesn't exist")) throw error
  return chromium.launch({ channel: 'chrome' })
})
const server = labServer().listen(0, '127.0.0.1')
await once(server, 'listening')
const origin = 'http://127.0.0.1:' + server.address().port
const page = await browser.newPage()
page.setDefaultTimeout(30000)
const errors = []
const requests = []
const reports = []
const upstream = []
channel('undici:request:create').subscribe(({ request }) => {
  if (request.origin.endsWith('.devfreelog.com')) upstream.push({ method: request.method, path: request.path })
})
page.on('pageerror', error => errors.push(error.message))
page.on('request', req => {
  if (!req.url().startsWith('blob:')) requests.push(req.url())
})
page.on('response', res => {
  if (res.url().endsWith('/report.json') && res.ok()) reports.push(res.json())
})

const cards = page.locator('article[data-report=plugin]')
const click = id => page.locator('#' + id).click()
const count = (from, endsWith) => requests.slice(from).filter(url => url.endsWith(endsWith)).length
const httpStatus = async path => (await page.request.get(origin + path)).status()

async function open(button) {
  const response = page.waitForResponse(res => res.url().includes('/api/open?'))
  if (button) await click(button)
  else await page.goto(origin)
  const catalog = await (await response).json()
  assert.ok(catalog.id, catalog.error)
  await page.locator('#status:is([data-state=ready],[data-state=blocked])').waitFor()
  assert.equal(await page.locator('#status').getAttribute('data-state'), 'ready',
    await page.locator('#status').innerText())
  const root = validateCatalog(catalog)
  assert.ok(await page.locator('[data-report=theme]').isVisible())
  const plugins = catalog.nodes.filter(n => n.parentNid === root.nid && n.type === '插件')
  assert.equal(await cards.count(), plugins.length)
  for (const key of ['checks', 'html', 'js', 'css']) {
    assert.equal(Number(await page.locator('#' + key).innerText()), 1 + plugins.length)
  }
  assert.deepEqual(await cards.evaluateAll(nodes => nodes.map(node => node.dataset.nid)), plugins.map(n => n.nid))
  for (const node of [root, ...plugins]) {
    const base = origin + packageBase(catalog, node)
    assert.ok(requests.includes(base + 'index.html'))
    for (const ext of ['.css', '.js']) {
      assert.ok(requests.some(url => url.startsWith(base + 'assets/') && url.endsWith(ext)))
    }
  }
  return { catalog, plugins }
}

async function expand(catalog, plugin, index, concurrent = false) {
  const card = cards.nth(index)
  const button = card.locator('button.files')
  // A page has one pointer. Dispatch independent DOM clicks for simultaneous imports.
  if (concurrent) await button.dispatchEvent('click')
  else await button.click()
  const list = card.locator('[data-chunk]')
  await list.waitFor()
  assert.ok((await list.getAttribute('data-chunk')).startsWith(packageBase(catalog, plugin) + 'assets/files-'))
  assert.match(await list.innerText(), /已复核 CSS 长度/)
}

async function exercise({ catalog, plugins }) {
  const initialReports = await Promise.all(reports.slice(-plugins.length - 1))
  const files = initialReports.flatMap(report => report.assets)
  assert.ok(files.every(file => file.bytes > 0))
  assert.ok(initialReports.every(report => !report.cached && report.assets.some(a => a.name.endsWith('.js'))))
  await Promise.all(plugins.map((plugin, index) => expand(catalog, plugin, index, true)))
  const from = requests.length
  await click('duplicate')
  await cards.nth(plugins.length).waitFor()
  assert.match(await cards.last().innerText(), /复用摘要/)
  assert.notEqual(await cards.last().getAttribute('data-instance'), await cards.first().getAttribute('data-instance'))
  await expand(catalog, plugins[0], plugins.length)
  assert.equal(count(from, '/check'), 1)
  assert.equal(count(from, '/report.json'), 1)
  assert.equal(count(from, '/stylesheet.bin'), 1)
  for (const ext of ['.html', '.js', '.css']) assert.equal(count(from, ext), 0, ext + ' 应复用')
  console.log(catalog.mode, catalog.exhibitId, 'NID', plugins.map(p => p.nid),
    '文件', files.length, '总字节', files.reduce((sum, file) => sum + file.bytes, 0))
  console.log('同 NID 二次挂载，授权预检 1 次，新增 HTML/JS/CSS 请求均为 0，CSS 二进制复核 1 次')
  return files.length
}

try {
  if (!live) {
    await exerciseBrowserNavigation(page, origin)
    await exerciseDOM(browser, origin)
    await exerciseNested(page, origin)
  }
  const first = await open()
  const oldBase = packageBase(first.catalog, first.plugins[0])
  assert.equal(await httpStatus(oldBase.replace('/track/', '/unknown/') + 'index.html'), 404)
  assert.equal(await httpStatus(oldBase.replace('share-v1', 'share-v9') + 'index.html'), 404)
  if (live) {
    const current = await open('live')
    assert.equal(await httpStatus(oldBase + 'index.html'), 410)
    assert.equal(current.catalog.mode, 'live')
    const { comparison } = current.catalog
    console.log('dev 对照', comparison)
    assert.ok(comparison.partial.allowed && !comparison.full.allowed, 'dev 对照展品授权结果已变，请重新选样本')
    const entries = await exercise(current)
    await exerciseNative(page, server, origin, current)
    assert.ok(upstream.every(req => req.method === 'GET'))
    const downloads = upstream.filter(req => req.path.includes('/packages/'))
    assert.equal(downloads.length, entries + current.plugins.length + 1)
    assert.ok(downloads.every(req => req.path.startsWith('/exhibits/' + current.catalog.exhibitId + '/')))
    console.log('dev 文件 GET', downloads.length, '（含浏览器 CSS 复核），拒绝样本文件请求 0')
    await click('revoke')
    await page.locator('#status[data-state=closed]').waitFor()
    assert.equal(await httpStatus(packageBase(current.catalog, current.plugins[0]) + 'report.json'), 410)
  } else {
    await exercise(first)
    const oldAssets = await exerciseNative(page, server, origin, first)
    const next = await open('account')
    assert.equal(next.catalog.account, 'B')
    assert.notEqual(next.catalog.id, first.catalog.id)
    assert.equal(await httpStatus(oldBase + 'index.html'), 410)
    assert.equal(await httpStatus(oldBase + 'report.json'), 410)
    for (const path of oldAssets) assert.equal(await httpStatus(path), 410)
    assert.equal(await cards.locator('.cache', { hasText: '复用摘要' }).count(), 0)
    const updated = await open('version')
    assert.notEqual(next.plugins[0].versionId, updated.plugins[0].versionId)
    assert.equal(await httpStatus(packageBase(next.catalog, next.plugins[0]) + 'stylesheet.bin'), 410)
    await expand(updated.catalog, updated.plugins[0], 0)
    console.log('账号与版本切换，旧入口、摘要与样式均为 410')

    // Server-side invalidation while qiankun still has the module in memory.
    const close = await page.request.delete(origin + '/r/' + updated.catalog.id + '/close', {
      headers: { origin },
    })
    assert.ok(close.ok())
    const beforeDeny = requests.length
    await click('duplicate')
    await page.locator('#status[data-state=blocked]').waitFor()
    assert.equal(count(beforeDeny, '/check'), 1)
    assert.equal(count(beforeDeny, '/report.json'), 0)
    assert.equal(await cards.count(), 0)
    console.log('缓存已热时服务端撤销，再挂载被拦截并销毁实例')

    await open('refresh')
    // A request that was already returned by the gateway arrives after account rollover.
    const started = Promise.withResolvers()
    const release = Promise.withResolvers()
    const finished = Promise.withResolvers()
    await page.route('**/stylesheet.bin', async route => {
      const response = await route.fetch()
      started.resolve()
      await release.promise
      await route.fulfill({ response })
      finished.resolve()
    }, { times: 1 })
    await cards.first().locator('button.files').click()
    await started.promise
    await open('account')
    release.resolve()
    await finished.promise
    assert.equal(await page.locator('[data-chunk]').count(), 0)
    assert.equal(await page.locator('[data-state=ready]').count(), 1)
    await fontCollision(page, open)
    const closed = Promise.all(page.workers().map(worker => once(worker, 'close')))
    await click('revoke')
    await page.locator('#status[data-state=blocked]').waitFor()
    await closed
    console.log('迟到响应未进入新账号，新会话主动撤销通过')
    assert.equal(upstream.length, 0)
  }
  assert.equal(await cards.count(), 0)
  assert.equal(await page.locator('.music-theme').count(), 0)
  assert.equal(await page.locator('#log').getByText('销毁失败').count(), 0)
  assert.ok(requests.every(url => url.startsWith(origin + '/')), '浏览器出现越过本地服务的请求')
  assert.deepEqual(errors, [])
  console.log('PASS', browser.version(), live ? 'dev 匿名只读' : '本地对照')
} catch (error) {
  console.error((await page.locator('body').innerText()).slice(0, 1200), errors)
  throw error
} finally {
  await browser.close()
  server.close()
}
