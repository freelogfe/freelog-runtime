import { test } from 'node:test'
import assert from 'node:assert/strict'
import { makeFetchCacheable } from '@qiankunjs/shared'
import { packageBase, validateCatalog, directPlugin } from '../shared/catalog.ts'
import { assetNames, decision, matchDeps, requireGrant, revalidate } from '../server/dev.ts'
import { fixture } from '../server/fixture.ts'

test('依赖按父 NID 和 NID 解析，同一作品的两个位置不串包', () => {
  const data = { ...fixture('A', '1'), id: 'session' }
  const root = validateCatalog(data)
  const x = directPlugin(data.nodes, root.nid, 'track')
  const y = directPlugin(data.nodes, root.nid, 'album')
  assert.equal(x.articleId, y.articleId)
  assert.notEqual(packageBase(data, x), packageBase(data, y))
  assert.equal(packageBase(data, root), '/r/session/music-v1/exhibits/local-music/packages/')
  assert.equal(packageBase(data, x), '/r/session/share-v1/exhibits/local-music/articles/track/packages/')
  assert.throws(() => directPlugin(data.nodes, x.nid, y.nid), /直接插件/)
  assert.throws(() => directPlugin(data.nodes, x.nid, 'missing'), /直接插件/)
})

test('按直属关系逐层下钻，主题和插件都不能跳过中间节点', () => {
  const data = fixture('A', '1')
  const root = validateCatalog(data)
  const track = directPlugin(data.nodes, root.nid, 'track')
  const lyrics = directPlugin(data.nodes, track.nid, 'lyrics')
  assert.equal(directPlugin(data.nodes, lyrics.nid, 'translations').type, '插件')
  assert.throws(() => directPlugin(data.nodes, root.nid, 'lyrics'), /直接插件/)
  assert.throws(() => directPlugin(data.nodes, track.nid, 'translations'), /直接插件/)
})

test('残缺依赖、重复 NID、环、异常路径和不同版本的 dep 均拒绝', () => {
  const data = fixture('A', '1')
  const [root, plugin] = data.nodes
  for (const changes of [{ parentNid: 'missing' }, { nid: root.nid }, { parentNid: plugin.nid }, { versionId: '../x' }]) {
    assert.throws(() => validateCatalog({ ...data, nodes: [root, { ...plugin, ...changes }] }))
  }
  const row = { ...plugin, resourceType: ['插件'] }
  matchDeps([plugin], [row])
  assert.throws(() => matchDeps([plugin], [{ ...row, version: '2.0.0' }]))
})

test('限定站内入口脚本与样式，两种路径都以资源包为根', () => {
  const html = '<script src="./assets/app.js"></script><script src="/static/old.js"></script>' +
    '<link href="/a.css" rel="stylesheet"><link rel="stylesheet" href="//cdn.test/a.css">' +
    '<script src="https://cdn.test/index.js"></script><script src="../escape.js"></script>' +
    '<script src="/a/%2e%2e/o.js"></script><link rel="prefetch" href="later.js">'
  assert.deepEqual(assetNames(html), ['assets/app.js', 'static/old.js', 'a.css'])
  assert.throws(() => assetNames('<html>denied</html>'))
})

test('授权必须匹配展品及布尔值，不能用响应顺序或 HTTP 成功代替', () => {
  const allow = { exhibitId: 'a', isAuth: true, authCode: 201 }
  const deny = { exhibitId: 'b', isAuth: false, authCode: 502 }
  assert.deepEqual(decision([allow, deny], 'b'), { allowed: false, code: 502 })
  assert.throws(() => decision([allow], 'b'))
  assert.throws(() => decision([allow, allow], 'a'))
  assert.throws(() => decision([{ ...allow, isAuth: 'true' }], 'a'))
})

test('全链路授权被撤销或版本发生漂移，拒绝原快照', async t => {
  const catalog = fixture('A', '1')
  const signal = new AbortController().signal
  let allowed = true
  const requests = []
  t.mock.method(globalThis, 'fetch', async url => {
    requests.push(url)
    const data = url.includes('/auth?') ? [{ exhibitId: catalog.exhibitId, isAuth: allowed, authCode: allowed ? 201 : 502 }]
      : { nodeId: catalog.nodeId, exhibitId: catalog.exhibitId,
        versionInfo: { dependencyTree: fixture('A', '2').nodes.map(row => ({ ...row, resourceType: [row.type] })) } }
    return Response.json({ errCode: 0, data })
  })
  assert.equal(await requireGrant(catalog, signal), 201)
  await assert.rejects(revalidate(catalog, signal), /版本或依赖/)
  allowed = false
  await assert.rejects(revalidate(catalog, signal), /拒绝 502/)
  assert.ok(requests.at(-1).includes('authType=4'))
})

for (const scope of ['assets', 'modules']) {
  test(scope + ' · 相同 URL 下第二个 fetch 被跳过，路径分区后正确', async () => {
    const calls = []
    const cached = user => makeFetchCacheable(async () => {
      calls.push(user)
      return new Response(user, { headers: { 'cache-control': 'no-store' } })
    }, { scope })
    const a = cached('A')
    const b = cached('B')
    const read = async (fn, path) => (await fn('https://example.test' + path, { credentials: 'include' })).text()
    try {
      assert.equal(await read(a, '/main.js'), 'A')
      assert.equal(await read(b, '/main.js'), 'A')
      assert.deepEqual(calls, ['A'])
      const data = fixture('A', '1')
      const path = id => packageBase({ ...data, id }, data.nodes[1]) + 'assets/main.js'
      assert.equal(await read(a, path('session-a')), 'A')
      assert.equal(await read(b, path('session-b')), 'B')
      assert.deepEqual(calls, ['A', 'A', 'B'])
    } finally {
      a.invalidate()
      b.invalidate()
    }
  })
}
