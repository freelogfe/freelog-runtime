import assert from 'node:assert/strict'
import { once } from 'node:events'
import { packageBase, validateCatalog } from '../shared/catalog.ts'

async function checkHTTP(page, origin, url) {
  const range = 'bytes=1024-1055'
  // A different client only has the URL, not the HttpOnly session cookie.
  assert.equal((await fetch(url, { headers: { range } })).status, 403)
  const head = await page.request.head(url)
  assert.equal(head.status(), 200)
  assert.equal(head.headers()['accept-ranges'], 'bytes')
  assert.equal(head.headers()['cache-control'], 'no-store')
  const size = Number(head.headers()['content-length'])
  const full = await page.request.get(url)
  assert.equal(full.status(), 200)
  const bytes = await full.body()
  assert.equal(bytes.length, size)
  for (const [spec, start, end] of [[range, 1024, 1055], ['bytes=-16', size - 16, size - 1],
    ['bytes=' + (size - 8) + '-', size - 8, size - 1]]) {
    const part = await page.request.get(url, { headers: { range: spec } })
    assert.equal(part.status(), 206)
    assert.equal(part.headers()['content-range'], 'bytes ' + start + '-' + end + '/' + size)
    assert.deepEqual(await part.body(), bytes.subarray(start, end + 1))
  }
  const past = await page.request.get(url, { headers: { range: 'bytes=' + size + '-' } })
  assert.equal(past.status(), 416)
  assert.equal(past.headers()['content-range'], 'bytes */' + size)
  assert.equal((await page.request.get(url + '?version=2')).status(), 400)
  assert.equal((await page.request.get(new URL('unlisted.wav', url).href)).status(), 404)
  assert.equal((await page.request.get(url, { headers: { origin: origin + '0' } })).status(), 403)
}

export async function exerciseNative(page, server, origin, { catalog, plugins }) {
  // Observe the HTTP server as well as the framework. Worker fetches can lack a Page initiator.
  const hits = []
  function observe(req, res) {
    res.once('finish', () => hits.push({ path: req.url, range: req.headers.range, status: res.statusCode,
      type: res.getHeader('content-type') }))
  }
  server.on('request', observe)
  const counts = () => page.locator('#fetches,#html,#js,#css').allTextContents()
  const before = await counts()
  const nodes = [validateCatalog(catalog), ...plugins.slice(0, 2)]
  const boxes = page.locator('.native-box')
  const buttons = page.locator('.native-open')
  await Promise.all(nodes.map((_, i) => buttons.nth(i).dispatchEvent('click')))
  await page.waitForFunction(n => document.querySelectorAll('.native-box[data-source]').length === n, nodes.length)
  const samples = []
  for (const [i, node] of nodes.entries()) {
    const base = packageBase(catalog, node) + 'assets/'
    const info = await boxes.nth(i).evaluate(async box => {
      const get = selector => box.querySelector(selector)
      const img = get('img')
      await img.decode()
      const family = getComputedStyle(get('.native-icon')).fontFamily
      await document.fonts.ready
      const loaded = [...document.fonts].some(f => f.family === family && f.status === 'loaded')
      return { family, loaded, image: img.currentSrc,
        background: getComputedStyle(get('.native-banner')).backgroundImage,
        worker: box.dataset.worker, source: box.dataset.source, bars: box.querySelectorAll('i').length,
        audio: get('audio').src, video: get('video').src }
    })
    assert.equal(info.family, 'fl-' + catalog.id + '-' + node.nid)
    assert.ok(info.loaded)
    assert.ok(info.background.includes(origin + base + 'contours-'))
    assert.ok(info.image.startsWith(origin + base + 'sleeve-'))
    assert.ok(info.worker.startsWith(base + 'spectrum.worker-'))
    assert.ok(info.source.startsWith(base + 'levels-'))
    assert.equal(info.bars, 24)
    assert.ok(info.audio.startsWith(origin + base + 'chime-'))
    assert.ok(info.video.startsWith(origin + base + 'clip-'))
    samples.push(info)
  }

  const players = '.native-box:not([hidden]) :is(audio,video)'
  await page.locator(players).evaluateAll(elements => Promise.all(elements.map(async el => {
    el.muted = true
    await el.play()
    el.currentTime = 5.5
  })))
  await page.waitForFunction(selector => [...document.querySelectorAll(selector)].every(el =>
    el.currentTime > 5.55 && !el.seeking && (el.localName !== 'video' || el.videoWidth === 320)), players)
  server.off('request', observe)
  for (const node of nodes) {
    const base = packageBase(catalog, node) + 'assets/'
    for (const [file, type] of Object.entries({
      contours: 'image/svg+xml', sleeve: 'image/svg+xml', pulse: 'font/ttf', 'spectrum.worker': 'text/javascript',
      levels: 'text/csv', chime: 'audio/wav', clip: 'video/webm',
    })) {
      const media = type.startsWith('audio/') || type.startsWith('video/')
      assert.ok(hits.some(h => h.path.startsWith(base + file + '-') && h.type === type &&
        (media ? h.status === 206 && h.range : h.status === 200)), node.nid + ' / ' + file)
    }
  }
  assert.deepEqual(await counts(), before)
  const files = new Set(hits.filter(h => h.status === 200 || h.status === 206).map(h => h.path))
  assert.equal(files.size, nodes.length * 7)
  await Promise.all([...files].map(async path => {
    const response = await fetch(origin + path, { method: 'HEAD' })
    assert.equal(response.status, 403, path)
  }))
  await page.waitForFunction(n => Number(document.querySelector('#native').textContent) >= n, nodes.length * 7)
  console.log('原生资源', nodes.map(n => n.nid), '每包 7 类，字体独立，Worker 采样 24，播放并定位 5.5s',
    '浏览器 206', hits.filter(h => h.status === 206).length, 'qiankun 总数与 HTML/JS/CSS 前后', before, await counts())

  await checkHTTP(page, origin, samples[0].audio)
  await checkHTTP(page, origin, samples[1].video)
  // Restart after network checks. Only the server initiates revocation, exercising the SSE path.
  await page.locator(players).evaluateAll(elements => Promise.all(elements.map(el => {
    el.currentTime = 1
    return el.play()
  })))
  const stopped = await page.request.post(origin + '/r/' + catalog.id + '/media-off', { headers: { origin } })
  assert.equal(stopped.status(), 200)
  await page.waitForFunction(selector => [...document.querySelectorAll(selector)].every(el =>
    el.paused && !el.hasAttribute('src') && el.readyState === 0), players)
  for (const url of [samples[0].audio, samples[1].video]) {
    const res = await page.request.get(url, { headers: { range: 'bytes=0-15' } })
    assert.equal(res.status(), 403)
    assert.equal(res.headers()['content-range'], undefined)
    assert.equal((await page.request.head(url)).status(), 403)
  }
  assert.equal((await page.request.get(samples[1].image)).status(), 200)
  assert.equal(await page.locator('.native-box[data-worker]').count(), nodes.length)
  const workers = page.workers().filter(w => samples.some(s => origin + s.worker === w.url()))
  assert.equal(workers.length, nodes.length)
  const closed = Promise.all(workers.map(w => once(w, 'close')))
  for (let i = 0; i < nodes.length; i++) await buttons.nth(i).click()
  await closed
  assert.equal(await page.locator('.native-box[data-worker]').count(), 0)
  console.log('无凭据 403，分段字节、HEAD、416 通过，服务端撤权后媒体停止并拒绝新请求，图片 200，收起回收 Worker')
  return [...files]
}

// Negative control. Keep distinct file URLs, undo only the family rename for this one mount.
export async function fontCollision(page, open) {
  const pattern = '**/r/**/assets/*.css'
  await page.route(pattern, async route => {
    const response = await route.fetch()
    const body = (await response.text()).replace(/fl-[a-f0-9-]{36}-\w+/g, 'fl-native-pulse')
    await route.fulfill({ response, body })
  })
  const { catalog } = await open('refresh')
  await page.unroute(pattern)
  const panels = page.locator('.native-open')
  await Promise.all([0, 1, 2].map(i => panels.nth(i).dispatchEvent('click')))
  await page.waitForFunction(() => document.querySelectorAll('.native-box[data-source]').length === 3)
  const fonts = await page.evaluate(async id => {
    await document.fonts.ready
    return performance.getEntriesByType('resource').map(e => new URL(e.name).pathname)
      .filter(p => p.startsWith('/r/' + id + '/') && p.endsWith('.ttf'))
  }, catalog.id)
  assert.equal(fonts.length, 1, '同名字体对照组行为发生变化')
  console.log('不区分字体名时，三个面板共用一份字体', fonts[0].split('/exhibits/')[1])
}
