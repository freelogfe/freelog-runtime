import { test } from 'node:test'
import assert from 'node:assert/strict'
import { Writable } from 'node:stream'
import { byteRange, serveAsset } from '../server/native.ts'

test('单区间支持截断、到末尾、后缀、空文件和越界，未实现的区间类型返回整份', () => {
  assert.deepEqual(byteRange('bytes=0-0', 1), { start: 0, end: 0 })
  assert.deepEqual(byteRange('bytes=64-300', 100), { start: 64, end: 99 })
  assert.deepEqual(byteRange('bytes=32-', 100), { start: 32, end: 99 })
  assert.deepEqual(byteRange('bytes=-1024', 100), { start: 0, end: 99 })
  for (const header of ['bytes=100-', 'bytes=-0']) {
    assert.deepEqual(byteRange(header, 100), { unsatisfied: true })
  }
  assert.deepEqual(byteRange('bytes=0-', 0), { unsatisfied: true })
  for (const header of [null, 'items=1-2', 'bytes=0-1,4-7', 'bytes=-']) assert.equal(byteRange(header, 42), null)
})

const audio = { file: new URL('../shared/assets/chime.wav', import.meta.url), name: 'chime.wav',
  type: 'audio/wav', native: true, media: true }
const session = () => ({ closed: new AbortController(), media: new AbortController(), delivered: 0, observers: new Set() })
const request = { method: 'GET', headers: { range: 'bytes=0-' } }

test('字体、图片、Worker 和媒体都先验权，拒绝后不检查文件是否存在', async () => {
  for (const name of ['font.ttf', 'poster.svg', 'worker.js', 'sample.csv', 'track.wav', 'demo.webm']) {
    const run = session()
    const asset = { native: true, name, file: new URL('./absent/' + name, import.meta.url),
      worker: name.endsWith('.js'), media: /\.(wav|webm)$/.test(name) }
    const deny = async () => { throw Object.assign(Error('未授权'), { status: 403 }) }
    await assert.rejects(serveAsset(request, {}, run, {}, asset, deny), { status: 403 })
    assert.equal(run.delivered, 0)
  }
})

test('等待验权时发生撤销，禁止响应头和文件内容外发', async () => {
  const run = session()
  await assert.rejects(serveAsset(request, {}, run, {}, audio, async () => {
    await Promise.resolve()
    run.media.abort()
  }), { status: 403 })
  assert.equal(run.delivered, 0)
})

for (const reason of ['closed', 'media']) {
  test('传输首块后撤销 ' + reason + '，销毁管线并且不计为完成交付', async () => {
    const run = session()
    let received = 0
    const response = new Writable({
      write(chunk, encoding, done) {
        received += chunk.length
        run[reason].abort()
        done()
      },
    })
    let size
    response.setHeader = () => {}
    response.writeHead = (status, headers) => {
      assert.equal(status, 206)
      size = headers['Content-Length']
    }
    await assert.rejects(serveAsset(request, response, run, {}, audio, async () => {}), { name: 'AbortError' })
    assert.ok(received > 0 && received < size)
    assert.equal(response.destroyed, true)
    assert.equal(run.delivered, 0)
  })
}
