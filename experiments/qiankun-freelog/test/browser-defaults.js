import assert from 'node:assert/strict'

const ready = page => page.locator('#status[data-state=ready]').waitFor({ timeout: 30000 })
const lab = (page, nid) => page.locator('[data-lab^="fl-' + nid + '-"]').first()
const path = (page, nid, expected) => page.waitForFunction(([id, value]) =>
  document.querySelector('article[data-nid="' + id + '"] [data-local-path]')?.textContent === value, [nid, expected])
const browserState = page => page.evaluate(() => ({
  url: location.href, count: history.length, state: history.state,
  entries: window.navigation?.entries().map(item => item.key),
}))

// 失败对照仅在独立 Vite 页面关闭宿主 DOM 扩展。用本地目标记录浏览器确实发出的文档请求。
export async function exerciseDefaultControl(browser, origin) {
  const page = await browser.newPage()
  const requests = []
  try {
    await page.route('**/src/navigation/defaults.ts*', route => route.fulfill({
      contentType: 'text/javascript', body: 'export function bindDefaults() { return () => {} }',
    }))
    await page.route(/\/(albums\/version|parent)$/, route => {
      const req = route.request()
      requests.push([req.method(), new URL(req.url()).pathname, req.postData()])
      return route.fulfill({ contentType: 'text/html', body: '<title>test document</title>' })
    })
    for (const selector of ['[data-plain]', 'form button:last-of-type']) {
      await page.goto(new URL('/albums/42', origin).href)
      await ready(page)
      const c = lab(page, 'track')
      await c.locator('summary').click()
      await c.locator(selector).click()
      await page.waitForURL(/\/(albums\/version|parent)$/)
      assert.equal(await page.title(), 'test document')
    }
    assert.deepEqual(requests, [['GET', '/albums/version', null], ['POST', '/parent', 'q=%E5%A4%9C%E8%88%AA']])
    console.log('CONTROL 原始链接发出 GET /albums/version，原始表单发出 POST /parent，均替换了顶层文档')
  } finally {
    await page.close()
  }
}

export async function exerciseBrowserNavigation(page, origin) {
  const url = new URL('/albums/42', origin).href
  await page.goto(url)
  await ready(page)
  const before = await browserState(page)
  const documents = []
  const request = r => { if (r.isNavigationRequest()) documents.push([r.method(), r.url()]) }
  page.on('request', request)
  const c = lab(page, 'track')
  const d = lab(page, 'lyrics')
  await page.locator('[data-load=lyrics]').click()
  await d.locator('summary').click()
  await c.locator('summary').click()
  await c.locator('[data-plain]').click()
  await path(page, 'track', '/version')
  await d.locator('[data-plain]').click()
  await path(page, 'lyrics', '/lines/2?lang=zh#verse')
  await page.locator('article[data-nid=track] [aria-label="插件后退"]').first().click()
  await path(page, 'track', '/')
  await path(page, 'lyrics', '/lines/2?lang=zh#verse')

  const query = d.locator('input')
  await query.fill('')
  await d.locator('form button').first().click()
  assert.equal(await query.evaluate(input => input.validity.valueMissing), true)
  await path(page, 'lyrics', '/lines/2?lang=zh#verse')
  await query.fill('a + b')
  await d.locator('form button').first().click()
  await path(page, 'lyrics', '/credits?q=a+%2B+b&by=button')
  await c.locator('form').evaluate(form => {
    const button = form.querySelector('button')
    button.setAttribute('formaction', '/version?discard=old#id')
    form.querySelector('input').value = 'query'
    form.requestSubmit(button)
  })
  await path(page, 'track', '/version?q=query&by=button#id')
  await c.locator('form button').last().click()
  assert.match(await c.locator('output').innerText(), /未发送/)
  await d.locator('[data-doc]').click()
  assert.match(await d.locator('output').innerText(), /独立文档/)
  await c.locator('[data-external]').click()
  assert.match(await c.locator('output').innerText(), /跨源/)

  // 同一应用的 Navigation 和 History 都操作一份虚拟条目。
  await c.locator('[data-navigate]').click()
  await path(page, 'track', '/parent?via=api')
  await c.locator('[data-back]').click()
  await path(page, 'track', '/version?q=query&by=button#id')
  await c.locator('[data-forward]').click()
  await path(page, 'track', '/parent?via=api')
  await d.locator('[data-navigate]').click()
  await path(page, 'lyrics', '/credits?via=api')
  await d.locator('[data-back]').click()
  await path(page, 'lyrics', '/credits?q=a+%2B+b&by=button')
  await d.locator('[data-forward]').click()
  await path(page, 'lyrics', '/credits?via=api')
  await path(page, 'album', '/')

  // 确认路由器自己的守卫也能补偿外部链接产生的条目。
  const guard = page.locator('article[data-nid=lyrics] input[type=checkbox]')
  await guard.check()
  await d.locator('[data-plain]').click()
  await page.locator('[data-guard]').waitFor()
  await d.locator('output').filter({ hasText: '/credits?via=api' }).waitFor()
  await guard.uncheck()
  await d.locator('[data-back]').click()
  await path(page, 'lyrics', '/credits?q=a+%2B+b&by=button')

  // D 刷新会回收 E，不换 C 的实例。父级原有卸载函数仍能销毁新 D。
  await page.locator('[data-load=translations]').click()
  await path(page, 'translations', '/')
  const trackId = await c.getAttribute('data-lab')
  const lyricsId = await d.getAttribute('data-lab')
  const checks = Number(await page.locator('#checks').innerText())
  await d.locator('[data-reload]').click()
  await page.locator('[data-lab="' + lyricsId + '"]').waitFor({ state: 'detached' })
  await d.waitFor()
  await path(page, 'lyrics', '/credits?q=a+%2B+b&by=button')
  assert.notEqual(await d.getAttribute('data-lab'), lyricsId)
  assert.equal(await c.getAttribute('data-lab'), trackId)
  assert.equal(await page.locator('article[data-nid=translations]').count(), 0)
  assert.equal(Number(await page.locator('#checks').innerText()), checks + 1)
  await page.locator('[data-unload=lyrics]').click()
  await d.waitFor({ state: 'detached' })
  await c.locator('[data-reload]').click()
  await page.locator('[data-lab="' + trackId + '"]').waitFor({ state: 'detached' })
  await c.waitFor()
  await path(page, 'track', '/parent?via=api')
  // React 文档级 selectionchange 若遗留在真实 document，会读到已撤销的旧窗口代理。
  await page.evaluate(() => document.dispatchEvent(new Event('selectionchange')))
  assert.deepEqual(await browserState(page), before)
  assert.deepEqual(documents, [])
  page.off('request', request)

  // 真实浏览器遍历。即使焦点在插件中也只允许 B 跟随地址栏，不吞掉系统返回。
  await page.locator('.theme-nav a[href="/favorites"]').click()
  await page.locator('[data-theme-path="/favorites"]').waitFor()
  await c.locator('summary').click()
  await c.locator('input').focus()
  await page.evaluate(() => {
    window.__traversals = []
    window.navigation.addEventListener('navigate', e => {
      if (e.navigationType === 'traverse') window.__traversals.push({
        source: e.sourceElement?.tagName ?? null, cancelable: e.cancelable, trusted: e.isTrusted, user: e.userInitiated,
      })
    })
  })
  await page.goBack()
  await page.locator('[data-theme-path="/albums/42"]').waitFor()
  await path(page, 'track', '/parent?via=api')
  const withForward = await browserState(page)
  await c.locator('[data-plain]').click()
  await path(page, 'track', '/version')
  assert.deepEqual(await browserState(page), withForward, '插件点击不能截断主题的前进分支')
  await page.goForward()
  await page.locator('[data-theme-path="/favorites"]').waitFor()
  // Chromium 输入层的鼠标侧键。另测带插件焦点的 UI 返回，不能把它视为 iOS 手势。
  const client = await page.context().newCDPSession(page)
  for (const button of ['back', 'forward']) {
    await c.locator('input').focus()
    for (const type of ['mousePressed', 'mouseReleased']) {
      await client.send('Input.dispatchMouseEvent', {
        type, button, buttons: type === 'mousePressed' ? (button === 'back' ? 8 : 16) : 0,
        x: 91, y: 84, clickCount: 1,
      })
    }
    const expected = button === 'back' ? '/albums/42' : '/favorites'
    await page.locator('[data-theme-path="' + expected + '"]').waitFor()
    await path(page, 'track', '/version')
  }
  await client.detach()
  const traversals = await page.evaluate(() => window.__traversals)
  assert.equal(traversals.length, 4)
  assert.ok(traversals.every(e => e.trusted && !e.source))
  assert.ok(traversals.slice(-2).every(e => e.user))
  const previous = await page.locator('#session').innerText()
  await page.reload()
  await ready(page)
  await page.locator('[data-theme-path="/favorites"]').waitFor()
  await path(page, 'track', '/')
  assert.notEqual(await page.locator('#session').innerText(), previous)
  console.log('PASS DOM 链接、GET、POST 拒绝、跨文档拒绝、Navigation、局部与整页刷新、主题历史遍历', traversals)
}

export async function exerciseDirectSubmission(browser, origin, fallback) {
  const page = await browser.newPage()
  try {
    if (fallback) await page.addInitScript(() => Object.defineProperty(window, 'navigation', { value: undefined }))
    await page.goto(new URL('/albums/42', origin).href)
    await ready(page)
    const before = await browserState(page)
    const reports = []
    page.on('request', req => { if (req.isNavigationRequest()) reports.push(req.url()) })
    await page.evaluate(() => {
      const form = document.querySelector('[data-lab^="fl-track-"] form')
      form.querySelector('input').value = 'direct'
      form.submit()
    })
    await path(page, 'track', '/parent?q=direct')
    assert.deepEqual(await browserState(page), before)
    assert.deepEqual(reports, [])
    console.log('PASS form.submit()', fallback ? '模拟缺少 Navigation API' : '原生 navigate 兜底')
  } finally {
    await page.close()
  }
}
