import { test } from 'node:test'
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { labServer } from '../server/main.ts'
import { packageBase } from '../shared/catalog.ts'
import { fixture } from '../server/fixture.ts'

// Keep the HTTP gateway and its cache real. Only the fixed dev origins are simulated.
async function start(t) {
  const server = labServer().listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(() => server.close())
  const origin = 'http://127.0.0.1:' + server.address().port
  const localFetch = globalThis.fetch
  const data = fixture('A', '1')
  const exhibitId = '1234567890abcdef12345678'
  const nodes = data.nodes.map(row => ({ ...row, resourceType: [row.type] }))
  const detail = { nodeId: data.nodeId, exhibitId, version: nodes[0].version, versionInfo: { dependencyTree: nodes } }
  const state = { allowed: true, files: [], revokeDuringCSS: false }
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    const { hostname, pathname, searchParams } = new URL(url)
    assert.equal(init.credentials, 'omit')
    assert.equal(init.redirect, 'error')
    assert.equal(init.method ?? 'GET', 'GET')
    if (hostname === 'file.devfreelog.com') {
      assert.ok(pathname.startsWith('/exhibits/' + exhibitId + '/'))
      state.files.push(pathname)
      if (pathname.endsWith('/packages/')) {
        return new Response('<script src="/app.js"></script><link rel="stylesheet" href="./app.css">',
          { headers: { 'content-type': 'text/html' } })
      }
      if (pathname.endsWith('/app.js')) return new Response('export {}', { headers: { 'content-type': 'text/javascript' } })
      if (state.revokeDuringCSS) state.allowed = false
      return new Response('body{color:blue}', { headers: { 'content-type': 'text/css' } })
    }
    assert.equal(hostname, 'api.devfreelog.com')
    const ok = value => Response.json({ errCode: 0, data: value })
    if (pathname.endsWith('/nodes/detail')) return ok({ nodeId: data.nodeId, themeInfo: detail })
    if (pathname.endsWith('/detail')) return ok(detail)
    if (pathname.endsWith('/dep')) {
      const requested = searchParams.get('articleNids').split(',')
      return ok(nodes.filter(node => requested.includes(node.nid)))
    }
    assert.ok(pathname.endsWith('/auth'))
    const id = searchParams.get('exhibitIds')
    const isAuth = id === exhibitId ? state.allowed : searchParams.get('authType') === '3'
    return ok([{ exhibitId: id, isAuth, authCode: isAuth ? 201 : 502 }])
  })
  const res = await localFetch(origin + '/api/open?mode=live', { method: 'POST', headers: { origin } })
  assert.equal(res.status, 200)
  const catalog = await res.json()
  const cookie = res.headers.get('set-cookie').split(';')[0]
  function get(path, nid = 'track') {
    const base = origin + packageBase(catalog, catalog.nodes.find(node => node.nid === nid))
    return localFetch(base + path, { headers: { cookie } })
  }
  return { state, get }
}

test('模拟真实节点时，树中存在但未通过 dep 核对的孙级插件没有资源入口', async t => {
  const { state, get } = await start(t)
  assert.equal((await get('report.json', 'lyrics')).status, 404)
  assert.equal((await get('index.html', 'translations')).status, 404)
  assert.deepEqual(state.files, [])
})

test('摘要命中也要回查权限，拒绝后不得复用旧结果或继续访问文件域', async t => {
  const { state, get } = await start(t)
  assert.equal((await (await get('report.json')).json()).cached, false)
  assert.equal((await (await get('report.json')).json()).cached, true)
  assert.equal(state.files.length, 3)
  state.allowed = false
  assert.equal((await get('report.json')).status, 403)
  assert.equal((await get('stylesheet.bin')).status, 410)
  assert.equal((await get('index.html')).status, 410)
  assert.equal(state.files.length, 3)
})

test('样式读取期间撤销，不把上游已返回的字节发给浏览器', async t => {
  const { state, get } = await start(t)
  assert.equal((await get('report.json')).status, 200)
  state.revokeDuringCSS = true
  const response = await get('stylesheet.bin')
  assert.equal(response.status, 403)
  assert.match(response.headers.get('content-type'), /application\/json/)
  assert.doesNotMatch(await response.text(), /color:blue/)
  assert.equal((await get('report.json')).status, 410)
})
