import assert from 'node:assert/strict'

// 同一套断言覆盖 Vite 源码、预览和独立网关。每次从主题深链进入。
export async function exerciseNested(page, origin) {
  const ready = () => page.locator('#status[data-state=ready]').waitFor()
  const route = path => page.locator('[data-theme-path="' + path + '"]').waitFor()
  const track = page.locator('[data-slot="track"]').first()
  const card = nid => track.locator('article[data-nid="' + nid + '"]')
  const historySize = () => page.evaluate(() => history.length)
  const visit = path => page.locator('nav[aria-label="主题路由"] a[href="' + path + '"]').click()

  const album = new URL('/albums/42', origin).href
  assert.equal((await page.goto(album)).status(), 200)
  await ready()
  await route('/albums/42')
  await page.reload()
  await ready()
  await route('/albums/42')
  const session = await page.locator('#session').innerText()
  const initial = await historySize()
  const browser = () => page.evaluate(() => ({
    href: location.href, length: history.length, state: history.state, events: window.__navigationEvents,
  }))
  await page.evaluate(() => {
    window.__navigationEvents = []
    for (const type of ['popstate', 'hashchange']) addEventListener(type, event => {
      window.__navigationEvents.push({ type, path: location.pathname, trusted: event.isTrusted })
    })
  })
  const before = await browser()
  assert.equal(before.state.current, '/albums/42')
  assert.equal('idx' in before.state, false, 'React Router 不应把初始 idx 合并进真实 state')
  const pathOf = nid => card(nid).locator('[data-local-path]').first()
  const back = nid => card(nid).getByRole('button', { name: '插件后退' }).first().click()
  const forward = nid => card(nid).getByRole('button', { name: '插件前进' }).first().click()
  const expectPath = async (nid, path) => {
    await pathOf(nid).filter({ hasText: new RegExp('^' + path.replace('?', '\\?') + '$') }).waitFor()
  }
  const local = card('track').getByRole('button', { name: '版本信息' })
  await local.click()
  await card('track').locator('[data-local-path="/version"]').waitFor()
  await card('track').getByRole('button', { name: '插件后退' }).click()
  await card('track').locator('[data-local-path="/"]').waitFor()
  await card('track').getByRole('button', { name: '插件前进' }).click()
  await card('track').locator('[data-local-path="/version"]').waitFor()
  await card('track').getByRole('button', { name: '插件后退' }).click()
  await card('track').locator('[data-local-path="/"]').waitFor()
  await card('track').getByRole('button', { name: '父级依赖' }).click()
  await card('track').locator('[data-local-path="/parent"]').waitFor()
  assert.ok(await card('track').getByRole('button', { name: '插件前进' }).isDisabled())
  await local.click()
  await card('track').locator('[data-local-path="/version"]').waitFor()
  await page.locator('article[data-nid=album] [data-local-path="/"]').waitFor()
  assert.equal(page.url(), album)
  assert.equal(await historySize(), initial)

  await card('track').locator('[data-load=lyrics]').click()
  await card('lyrics').locator('[data-load=translations]').click()
  await card('translations').waitFor()
  assert.equal(await page.locator('#checks').innerText(), '6')
  assert.equal(await historySize(), initial)
  assert.equal(await track.locator('article').count(), 3)
  // D 是真正的 createWebHistory。取消一次浏览器式后退，Vue 会执行反向 history.go 恢复游标。
  const verse = '/lines/2?lang=zh#verse'
  const lyrics = card('lyrics')
  await lyrics.getByRole('link', { name: '逐行' }).click()
  await expectPath('lyrics', verse)
  await lyrics.getByRole('link', { name: '署名' }).click()
  await expectPath('lyrics', '/credits')
  await lyrics.getByRole('checkbox').check()
  await back('lyrics')
  await lyrics.locator('[data-guard]').waitFor()
  await expectPath('lyrics', '/credits')
  await lyrics.getByRole('checkbox').uncheck()
  await back('lyrics')
  await expectPath('lyrics', verse)
  await forward('lyrics')
  await expectPath('lyrics', '/credits')

  // E 和 C 都是默认 BrowserRouter，不能共用同一个 document.defaultView.history。
  await card('translations').getByRole('button', { name: '版本信息' }).click()
  await expectPath('translations', '/version')
  await card('translations').getByRole('link', { name: '构建' }).click()
  await expectPath('translations', '/version?tab=build#id')
  await back('translations')
  await expectPath('translations', '/')
  await forward('translations')
  await expectPath('translations', '/version?tab=build#id')
  await expectPath('track', '/version')
  await expectPath('lyrics', '/credits')

  // 同一个任务里连续触发两个不同框架的遍历，不能靠“最后一个发起者”推断事件归属。
  for (const direction of ['后退', '前进']) {
    await track.evaluate((root, action) => {
      for (const nid of ['lyrics', 'translations']) {
        root.querySelector('article[data-nid="' + nid + '"] button[aria-label="插件' + action + '"]').click()
      }
    }, direction)
    await expectPath('lyrics', direction === '后退' ? verse : '/credits')
    await expectPath('translations', direction === '后退' ? '/' : '/version?tab=build#id')
    await expectPath('track', '/version')
  }

  // 同一个 NID 的第二个实例也从根路径开始。
  await page.locator('#duplicate').click()
  const sibling = page.locator('[data-slot=track]').nth(1)
  await sibling.locator('[data-local-path="/"]').waitFor()
  await sibling.getByRole('button', { name: '父级依赖' }).click()
  await sibling.locator('[data-local-path="/parent"]').waitFor()
  await expectPath('track', '/version')
  assert.deepEqual(await browser(), before)

  // 相同的两个构建继续交替嵌套到 I，每个实例都走一次独立后退和前进。
  for (const [nid, vue] of [['source', true], ['annotation', false], ['citation', true], ['author', false]]) {
    await track.locator('[data-load=' + nid + ']').click()
    await expectPath(nid, '/')
    if (vue) await card(nid).getByRole('link', { name: '逐行' }).click()
    else await card(nid).getByRole('button', { name: '父级依赖' }).click()
    const path = vue ? verse : '/parent'
    await expectPath(nid, path)
    await back(nid)
    await expectPath(nid, '/')
    await forward(nid)
    await expectPath(nid, path)
  }
  assert.deepEqual(await browser(), before)
  assert.equal(await track.locator('article').count(), 7)
  await expectPath('lyrics', '/credits')
  await visit('/favorites')
  await route('/favorites')
  assert.equal(new URL(page.url()).pathname, '/favorites')
  assert.equal(await historySize(), initial + 1)
  await page.goBack()
  await route('/albums/42')
  await page.goForward()
  await route('/favorites')
  assert.equal(await page.locator('#session').innerText(), session)
  assert.equal(await card('translations').count(), 1)
  await expectPath('track', '/version')
  await expectPath('lyrics', '/credits')
  await expectPath('translations', '/version?tab=build#id')
  await expectPath('author', '/parent')
  // single-spa 还可能为 B 自己的 pushState 补发一个非原生 popstate。
  const { events } = await browser()
  assert.deepEqual(events.filter(e => e.trusted).map(e => e.path), ['/albums/42', '/favorites'])
  assert.ok(events.every(e => e.type === 'popstate' && ['/albums/42', '/favorites'].includes(e.path)))
  await card('track').locator('[data-unload=lyrics]').click()
  await card('translations').waitFor({ state: 'detached' })
  await card('lyrics').waitFor({ state: 'detached' })
  const destroyed = await page.locator('#log li').filter({ hasText: '销毁' }).allTextContents()
  // UI 日志为倒序，翻译插件必须比父级歌词插件先销毁。
  assert.match(destroyed[0], /fl-lyrics-/)
  assert.match(destroyed[1], /fl-translations-/)
  assert.match(destroyed[5], /fl-author-/)
  await card('track').locator('[data-load=lyrics]').click()
  await card('lyrics').waitFor()
  await expectPath('lyrics', '/')
  await visit('/')
  await route('/')
  assert.equal(await page.locator('#checks').innerText(), '12')
  await page.locator('#account').click()
  await page.locator('#session').filter({ hasText: '账号 B' }).waitFor()
  await ready()
  assert.equal(await page.locator('article[data-instance]').count(), 3)
  assert.equal(await card('lyrics').count(), 0)
  await card('track').locator('[data-local-path="/"]').waitFor()
  assert.equal(await page.locator('#log').getByText('销毁失败').count(), 0)
  console.log('PASS A → I · Vue Router / React Router · 真实历史与事件隔离、守卫回滚、同 NID 多开、子树重建')
}
