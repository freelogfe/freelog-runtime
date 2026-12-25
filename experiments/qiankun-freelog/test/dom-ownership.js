import assert from 'node:assert/strict'

async function open(page, prefix, index = 0) {
  const panel = page.locator('[data-dom-lab^="fl-' + prefix + '-"]').nth(index)
  await panel.locator('summary').click()
  await panel.locator('output[data-ready]').waitFor()
  const name = await panel.getAttribute('data-dom-lab')
  const layer = page.locator('[data-dom-layer="' + name + '"]')
  const stats = () => panel.locator('output').evaluate(node => ({ ...node.dataset }))
  return { name, panel, stats, layer, button: layer.locator('[data-hit]') }
}

// 只去掉新扩展，保留导航、默认动作和 qiankun 的 document 视图。通过 Vite 临时页面注入。
export async function exerciseDomControl(browser, origin) {
  const page = await browser.newPage()
  page.setDefaultTimeout(20000)
  try {
    await page.route('**/src/dom/ownership.ts*', route => route.fulfill({
      contentType: 'text/javascript',
      body: `export function createOwnership() {
        return {
          globals: (_, methods) => methods, register() {}, document() {}, get: (target, key) => Reflect.get(target, key, target),
          attach: () => document.createElement('div'), detach() {}, dispose() {},
        }
      }`,
    }))
    await page.goto(new URL('/albums/42', origin).href)
    await page.locator('#status[data-state=ready]').waitFor()
    await page.locator('button[data-load=lyrics]').first().click()
    const react = await open(page, 'track')
    const vue = await open(page, 'lyrics')
    for (const lab of [react, vue]) {
      const data = await lab.stats()
      assert.equal(data.body, '一致')
      assert.equal(data.window, '实例')
      assert.equal(data.owned, '0/8')
      assert.equal(data.portal, '宿主')
      assert.equal(data.target, 'body')
    }
    const before = Number((await react.stats()).document || 0)
    await page.locator('[data-body-probe="' + vue.name + '"] [data-body-hit]').evaluate(node => node.click())
    assert.equal(Number((await react.stats()).document), before + 1)
    console.log('CONTROL 无所有权扩展 · 两组节点均 0/8，body 指向容器，Vue 点击进入 React 文档监听')
  } finally {
    await page.close()
  }
}

// 独立页面保存旧节点，模拟插件被外部代码持有。测试结束连同这个故意保留的引用一起关闭。
export async function exerciseDOM(browser, origin) {
  const page = await browser.newPage()
  page.setDefaultTimeout(20000)
  const errors = []
  page.on('pageerror', error => errors.push(error.message))
  page.on('console', msg => { if (msg.type() === 'error') errors.push(msg.text().slice(0, 180)) })
  try {
    await page.addInitScript(() => {
      const p = Node.prototype
      const owner = () => Object.getOwnPropertyDescriptor(p, 'ownerDocument').get
      const get = owner()
      const clone = p.cloneNode
      const signals = []
      const add = EventTarget.prototype.addEventListener
      EventTarget.prototype.addEventListener = function(type, callback, options) {
        if (type === 'fl-check') signals.push(options?.signal)
        return add.call(this, type, callback, options)
      }
      const listen = p.addEventListener
      const remove = p.removeEventListener
      window.auditDom = () => ({
        restored: get === owner() && clone === p.cloneNode && listen === p.addEventListener && remove === p.removeEventListener,
        signals: signals.map(signal => signal?.aborted),
      })
      window.rawDocument = node => get.call(node)
      window.hostHits = 0
      document.addEventListener('click', event => {
        if (event.target.hasAttribute('data-hit')) window.hostHits++
      })
    })
    const album = new URL('/albums/42', origin).href
    await page.goto(album)
    await page.locator('#status[data-state=ready]').waitFor()
    const history = () => page.evaluate(() => [location.href, window.history.length, window.history.state])
    const before = await history()
    await page.evaluate(() => {
      const theme = document.querySelector('.music-theme').ownerDocument
      window.themeHits = 0
      theme.addEventListener('click', () => window.themeHits++)
      window.themeNative = theme !== document && theme.defaultView.history === history &&
        theme.defaultView.location === location
    })
    assert.equal(await page.evaluate(() => window.themeNative), true)
    await page.locator('button[data-load=lyrics]').first().click()
    await page.locator('article[data-nid=lyrics]').waitFor()
    assert.equal(await page.evaluate(() => window.themeHits), 0)
    await page.locator('#duplicate').click()
    assert.equal(await page.evaluate(() => window.themeHits), 1)
    const react = await open(page, 'track')
    const vue = await open(page, 'lyrics')
    const sibling = await open(page, 'track', 1)
    const labs = [react, vue, sibling]
    for (const lab of labs) {
      assert.deepEqual(await lab.stats(), {
        owned: '8/8', window: '实例', body: '一致', attached: '实例', native: '真实文档',
        portal: '实例', target: '外部', ready: '已就绪',
      })
      assert.equal(await lab.layer.evaluate((node, name) => {
        const inline = document.querySelector('[data-body-probe="' + name + '"]')
        const container = inline.parentElement
        const article = container.querySelector('article[data-instance]')
        return container.dataset.name === name && !document.querySelector('#theme').contains(node) &&
          node.ownerDocument === inline.ownerDocument && node.ownerDocument === article.ownerDocument &&
          node.ownerDocument.defaultView !== window && window.rawDocument(article) === document &&
          node.ownerDocument.querySelector('[data-body-probe]') === inline &&
          node.ownerDocument.querySelector('[data-hit]') === node.querySelector('[data-hit]')
      }, lab.name), true)
    }
    // 在两份同 NID 之间同步移动一个脱离过的真实节点，测试归属更新，无需等待 MutationObserver。
    assert.equal(await page.evaluate(([a, b]) => {
      const first = document.querySelector('[data-dom-layer="' + a + '"]')
      const second = document.querySelector('[data-dom-layer="' + b + '"]')
      const fresh = first.ownerDocument.createElement('i')
      first.append(fresh)
      const initial = fresh.ownerDocument === first.ownerDocument
      second.append(fresh)
      const moved = fresh.ownerDocument === second.ownerDocument && first.ownerDocument !== second.ownerDocument
      fresh.remove()
      return initial && moved && fresh.ownerDocument === first.ownerDocument
    }, [react.name, sibling.name]), true)

    for (const lab of [vue, sibling, react]) {
      await lab.button.click()
      await lab.button.press('k')
      await page.locator('[data-body-probe="' + lab.name + '"] [data-body-hit]').evaluate(node => node.click())
    }
    assert.equal(await page.evaluate(() => window.themeHits), 1)
    assert.equal(await page.evaluate(() => document.onkeydown === null), true)
    for (const lab of labs) {
      const data = await lab.stats()
      assert.deepEqual([data.property, data.replaced], ['1', undefined])
      assert.deepEqual([data.child, data.parent ?? '0', data.document, data.once, data.keys, data.aborted],
        ['2', lab === vue ? '0' : '2', '2', '1', '1', undefined])
    }
    assert.equal(await page.evaluate(() => window.hostHits), 3)
    await react.layer.locator('a').click()
    await vue.layer.locator('a').click()
    await page.locator('article[data-nid=lyrics] [data-local-path="/credits"]').waitFor()
    await page.locator('[data-slot=track]').first().locator('[data-local-path="/version"]').waitFor()
    await page.locator('[data-slot=track]').nth(1).locator('[data-local-path="/"]').waitFor()
    assert.deepEqual(await history(), before)

    // 每个实例留下 document、window 和一个普通节点三条订阅，核对实际传给浏览器的 signal。
    const fire = () => page.evaluate(() => {
      document.dispatchEvent(new Event('fl-check'))
      window.dispatchEvent(new Event('fl-check'))
      document.dispatchEvent(new Event('selectionchange'))
      return window.oldPanels.map(panel => {
        panel.querySelector('[data-dynamic]').dispatchEvent(new Event('fl-check'))
        const { docLeak, winLeak, nodeLeak } = panel.querySelector('output').dataset
        return [docLeak, winLeak, nodeLeak].map(Number)
      })
    })
    await page.evaluate(names => {
      window.oldPanels = names.map(name => document.querySelector('[data-dom-lab="' + name + '"]'))
    }, labs.map(lab => lab.name))
    const audit = () => page.evaluate(() => window.auditDom())
    assert.deepEqual(await fire(), [[1, 1, 1], [1, 1, 1], [1, 1, 1]])
    assert.deepEqual((await audit()).signals, Array(9).fill(false))
    await page.locator('button[data-unload=lyrics]').first().click()
    await vue.layer.waitFor({ state: 'detached' })
    await page.locator('article[data-nid=lyrics]').waitFor({ state: 'detached' })
    assert.deepEqual(await fire(), [[2, 2, 2], [1, 1, 1], [2, 2, 2]])
    assert.deepEqual((await audit()).signals, [false, false, false, true, true, true, false, false, false])
    await page.locator('button[data-load=lyrics]').first().click()
    const next = await open(page, 'lyrics')
    assert.notEqual(next.name, vue.name)
    await next.button.click()
    assert.equal((await next.stats()).child, '1')
    // 停在账号切换的两次会话之间，检查最后一个插件退出是否恢复 Node 原型。
    let cleanup
    await page.route('**/api/open?*', async route => {
      cleanup = await audit()
      await route.continue()
    })
    await page.locator('#account').click()
    await page.locator('#session').filter({ hasText: '账号 B' }).waitFor()
    await page.locator('#status[data-state=ready]').waitFor()
    assert.deepEqual(cleanup, { restored: true, signals: Array(12).fill(true) })
    assert.deepEqual(await fire(), [[2, 2, 2], [1, 1, 1], [2, 2, 2]])
    assert.equal(await page.locator('.fl-card, [data-body-probe]').count(), 0)
    assert.equal(await page.locator('#log').getByText(/销毁失败|实验回收失败/).count(), 0)
    assert.deepEqual(errors, [])
    console.log('PASS DOM · 两个 React 实例 + 嵌套 Vue · 8/8 身份、Portal / Teleport、父级 2 / 0、跨实例移动、12 条订阅回收、原型恢复')
  } finally {
    await page.close()
  }
}
