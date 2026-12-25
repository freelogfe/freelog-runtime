import assert from 'node:assert/strict'
import { once } from 'node:events'
import { readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { chromium } from 'playwright'
import ts from 'typescript'
import { createServer } from 'vite'
import { labServer } from '../server/main.ts'

// 从已安装的根 ESM 入口取出运行时名单。新增导出没有真实演示时测试必须失败。
const entry = import.meta.resolve('qiankun')
const source = ts.createSourceFile('entry.js', await readFile(new URL(entry), 'utf8'), ts.ScriptTarget.Latest)
const exports = source.statements.filter(ts.isExportDeclaration).flatMap(({ exportClause }) => {
  assert.ok(exportClause && ts.isNamedExports(exportClause), '导出结构改变，需要复核 API 清单')
  return exportClause.elements.map(element => element.name.text)
})
assert.equal(exports.length, 17)

const executablePath = process.env.PLAYWRIGHT_EXECUTABLE_PATH
const browser = await chromium.launch({ executablePath }).catch(error => {
  if (executablePath || !error.message.includes("Executable doesn't exist")) throw error
  return chromium.launch({ channel: 'chrome' })
})
const seen = new Set()
const errors = []
const event = (page, key) => page.locator('#events [data-api="' + key + '"]')

async function run(origin, lesson) {
  const page = await browser.newPage()
  page.setDefaultTimeout(15000)
  page.on('pageerror', e => errors.push(lesson + ' · ' + e.message))
  page.on('response', response => {
    if (response.status() >= 400) errors.push(lesson + ' · ' + response.status() + ' ' + response.url())
  })
  try {
    await page.goto(origin + 'api.html?lesson=' + lesson)
    const result = page.locator('#result')
    const step = async (index, all = false) => {
      await page.locator(all ? '#all' : '#next').click()
      await page.waitForFunction(n => {
        const state = document.querySelector('#result').dataset.state
        return state === 'failed' || (state !== 'running' &&
          document.querySelectorAll('#plan [data-state=done]').length === n)
      }, index)
      assert.notEqual(await result.getAttribute('data-state'), 'failed', await result.textContent())
    }

    if (lesson === 'react' || lesson === 'vue') {
      await step(1)
      const panel = page.locator('#first .native-open')
      await panel.click()
      await page.locator('#first [data-worker]').waitFor()
      await step(2)
      assert.match(await page.locator('#first [data-notice]').innerText(), /已更新/)
      assert.equal(await panel.getAttribute('aria-expanded'), 'true', 'update 不应重建组件树')
      await step(3)
      assert.equal(await panel.count(), 0)
      await step(4)
      assert.equal(await panel.getAttribute('aria-expanded'), 'false')
      assert.equal(await event(page, 'beforeLoad').count(), 1)
      assert.equal(await event(page, 'afterMount').count(), 2)
      await step(5)
      assert.equal(await page.locator('#stage .native-open').count(), 2)
      await step(6)
      assert.equal(await panel.count(), 0)
      assert.equal(await page.locator('#second .native-open').count(), 1)
      await step(7)
      assert.equal(await page.locator('#stage .native-open').count(), 0)
      assert.equal(await event(page, 'afterUnmount').count(), 3)
      assert.equal(await event(page, 'beforeUnmount').count(), 3)
      assert.equal(await event(page, 'beforeMount').count(), 3)
      for (const name of ['loadPromise', 'bootstrapPromise', 'mountPromise', 'unmountPromise',
        'mount', 'unmount', 'unload', 'getStatus', 'update']) assert.ok(await event(page, name).count(), name)
    } else if (lesson.startsWith('routes')) {
      const deep = lesson.endsWith('#plugin')
      await step(1)
      assert.equal(await page.locator('#stage .native-open').count(), 0)
      await step(2)
      assert.equal(new URL(page.url()).hash, deep ? '#plugin' : '#theme')
      assert.equal(await event(page, 'setDefaultMountApp').count(), deep ? 0 : 1)
      assert.equal(await page.locator(deep ? '.resource-plugin' : '.music-theme').count(), 1)
      await step(3)
      assert.equal(new URL(page.url()).hash, deep ? '#theme' : '#plugin')
      await step(4)
      assert.match(await event(page, 'unloadApplication').innerText(), /2 条/)
      await step(5)
      assert.equal(await event(page, 'runAfterFirstMounted').count(), 1)
      assert.equal(await event(page, 'beforeLoad').count(), 3)
      assert.equal(await event(page, 'afterMount').count(), 4)
      assert.equal(await page.locator(deep ? '.music-theme' : '.resource-plugin').count(), 1)
      assert.deepEqual(await event(page, 'started').allTextContents(), ['startedfalse', 'startedtrue'])
      if (deep) await page.waitForTimeout(3200) // 等过 Vue 开发版的 DevTools 计时器
    } else if (lesson === 'modules') {
      await step(1)
      assert.equal(await page.locator('[data-song]').count(), 0)
      await step(2)
      assert.equal(await page.locator('[data-song]').textContent(), '主频道 · 暮色山谷')
      assert.equal(await page.evaluate(() => 'labChannel' in window), false)
      await step(3)
      assert.equal(await event(page, 'selection').count(), 2)
      await step(4)
      assert.equal(await page.locator('[data-song]').textContent(), '备用频道 · 暮色山谷')
      await step(5)
      assert.equal(await event(page, 'selection').count(), 3)
      assert.equal(await event(page, 'plugins.dispose').count(), 2)
      for (const key of ['importHook', 'loadHook', 'Rebuild']) assert.equal(await event(page, key).count(), 1)
      for (const key of ['nodeTransformer','streamTransformer','resolveHook','Free']) assert.ok(await event(page,key).count(),key)
    } else if (lesson === 'failures') {
      await step(4, true)
      assert.equal(await event(page, '全局回调').count(), 1)
      assert.match(await event(page, '全局回调').textContent(), /slow-route/)
      assert.equal(await event(page, 'LoadAppTimeoutError').count(), 2)
      assert.match(await event(page, 'removeErrorHandler').first().textContent(), /true/)
      assert.match(await event(page, 'removeErrorHandler').last().textContent(), /false/)
    } else {
      await step(1)
      await event(page, '预取请求').nth(2).waitFor()
      assert.equal(await page.locator('#stage script').count(), 0)
    }
    assert.equal(await result.getAttribute('data-state'), 'done')
    for (const name of await page.locator('#events code').allTextContents()) seen.add(name)
    assert.deepEqual(errors, [])
    console.log('PASS', lesson)
  } catch (error) {
    console.error(lesson, errors, (await page.locator('#events').textContent()).slice(-420))
    throw error
  } finally {
    await page.close()
  }
}

async function check(origin) {
  seen.clear()
  for (const lesson of ['react','vue','routes','routes#plugin','modules','failures','prefetch']) {
    await run(origin, lesson)
  }
  assert.deepEqual(exports.filter(name => !seen.has(name)), [])
  console.log('PASS', exports.length, '个根导出，9 个实例成员，5 个主应用钩子')
}

try {
  const lab = labServer().listen(0, '127.0.0.1')
  await once(lab, 'listening')
  try {
    await check('http://127.0.0.1:' + lab.address().port + '/')
  } finally { lab.close() }
  const dev = await createServer({ root: resolve('host'), server: { port: 0 } })
  await dev.listen()
  try { await check(dev.resolvedUrls.local[0]) }
  finally { await dev.close() }
} finally {
  await browser.close()
}
