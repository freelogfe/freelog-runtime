import assert from 'node:assert/strict'
import { load } from 'cheerio'
import { openDev, detail, assetNames, revalidate, requireGrant } from '../server/dev.ts'
import { packagePath, validateCatalog } from '../shared/catalog.ts'

// Read-only upstream contract check. No user-controlled target, live code execution or playback.
const files = 'https://file.devfreelog.com'
const signal = AbortSignal.timeout(45000)
const options = { signal, redirect: 'error', credentials: 'omit', cache: 'no-store' }
const catalog = await openDev(signal)
const root = validateCatalog(catalog)
const plugin = catalog.nodes.find(n => n.parentNid === root.nid && n.nid === '72c680c23a69')
assert.ok(plugin, '音乐节点的主页分享插件已变更，请核对 dev 样本')
const base = node => files + packagePath(catalog.exhibitId, node)

async function text(url, type) {
  const response = await fetch(url, options)
  assert.equal(response.status, 200)
  assert.ok(response.headers.get('content-type')?.startsWith(type))
  return response.text()
}

async function probe(url, start, size) {
  const range = start + '-' + (start + 31)
  const res = await fetch(url, { ...options, headers: { Range: 'bytes=' + range, 'Accept-Encoding': 'identity' } })
  const contentRange = res.headers.get('content-range')
  const total = Number(contentRange?.split('/')[1])
  try {
    assert.equal(res.status, 206, '上游未按区间响应，停止读取')
    assert.ok(Number.isSafeInteger(total) && total >= start + 32)
    assert.equal(contentRange, 'bytes ' + range + '/' + total)
    if (size !== undefined) assert.equal(total, size)
    let length = 0
    for await (const chunk of res.body) {
      length += chunk.length
      assert.ok(length <= 32)
    }
    assert.equal(length, 32)
  } finally {
    if (!res.bodyUsed) await res.body?.cancel()
  }
  return { path: new URL(url).pathname, status: res.status, contentRange, type: res.headers.get('content-type') }
}

const $ = load(await text(base(root), 'text/html'))
const icon = $('link[rel="icon"]').attr('href')
assert.equal(icon, './vite.svg')
const html = await text(base(plugin), 'text/html')
const css = assetNames(html).find(name => /^assets\/index-[\w-]+\.css$/.test(name))
assert.ok(css)
const cssURL = new URL(css, base(plugin))
const font = (await text(cssURL, 'text/css')).match(/url\(["']?(\.\/NotoSans-Regular-[\w-]+\.ttf)["']?\)/)?.[1]
assert.ok(font, '未找到当前样本的包内字体')
await revalidate(catalog, signal)
const results = await Promise.all([probe(new URL(icon, base(root)), 0), probe(new URL(font, cssURL), 0)])
await revalidate(catalog, signal)
console.log('真实包内资源', results)

// A different exhibit must have its own grant and version, independent of the theme.
const audio = { nodeId: catalog.nodeId, exhibitId: '6881e294763b440030dc1029' }
async function audioSnapshot() {
  const code = await requireGrant(audio, signal)
  const { nodeId, exhibitId, versionInfo } = await detail(audio, signal)
  assert.deepEqual({ nodeId, exhibitId }, audio)
  const { mime, fileSize } = versionInfo.exhibitProperty
  const versionId = versionInfo.dependencyTree.find(n => n.parentNid === '')?.versionId
  assert.ok(versionId)
  assert.equal(mime, 'audio/mpeg')
  return { code, versionId, mime, size: Number(fileSize) }
}
const before = await audioSnapshot()
const parts = []
for (const offset of [0, 1024]) {
  if (offset) assert.deepEqual(await audioSnapshot(), before)
  parts.push(await probe(files + '/exhibits/' + audio.exhibitId, offset, before.size))
}
assert.deepEqual(await audioSnapshot(), before)
console.log('独立音频展品', before, parts)
