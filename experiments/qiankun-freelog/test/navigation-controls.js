import assert from 'node:assert/strict'

// 仅在单独的临时浏览器页面替换宿主扩展。不改 qiankun、Vue/React 代码或网关响应。
// 对照组仍使用同一份历史栈，只安装 history / location，故意保留原始 document.defaultView。
export async function exerciseControl(browser, origin) {
  const page = await browser.newPage()
  page.setDefaultTimeout(15000)
  try {
    await page.route('**/src/navigation/isolation.ts*', route => route.fulfill({
      contentType: 'text/javascript',
      body: `
        import { createSessionHistory } from '/src/navigation/session.ts'
        export function isolateNavigation(options) {
          if (options.native) return { name: 'native-theme' }
          return {
            name: 'test-globals-only',
            bootstrap({ compartment }) {
              const local = createSessionHistory(location.origin, () => {})
              compartment.defineUnshadowableGlobals({
                history: { value: local.history, configurable: true },
                location: { value: local.location, configurable: true },
              })
              return () => async () => {}
            },
          }
        }
      `,
    }))
    await page.goto(new URL('/albums/42', origin).href)
    await page.locator('#status[data-state=ready]').waitFor()
    const before = await page.evaluate(() => ({ length: history.length, idx: history.state.idx }))
    assert.equal(before.idx, 0, '对照组应复现 React Router 初始化污染宿主 state')
    await page.locator('article[data-nid=track]').getByRole('button', { name: '版本信息' }).click()
    await page.waitForURL('**/version')
    assert.equal(await page.evaluate(() => history.length), before.length + 1)
    console.log('CONTROL 仅替换 history / location · React 初始化写入真实 idx，插件跳转导致地址变成 /version，真实历史 +1')
  } finally {
    await page.close()
  }
}
