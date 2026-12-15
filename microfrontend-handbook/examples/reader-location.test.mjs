import test from 'node:test'
import assert from 'node:assert/strict'
import { readPosition, writePosition } from './reader-location.mjs'

test('旧链接只迁移主题，插件、重复参数、hash 保留，二次写入稳定', () => {
  const old = new URL('https://node.example/v0.5?theme=%2Fhome&w652207=%2F&q=a&q=b#note')
  const position = readPosition(old)
  assert.deepEqual(position, { theme: '/home', w652207: '/' })
  const next = writePosition(old, position)
  assert.equal(next.href, 'https://node.example/v0.5/home?w652207=%2F&q=a&q=b#note')
  assert.deepEqual(readPosition(new URL(next.href)), position)
  assert.equal(writePosition(next, position).href, next.href)
  assert.equal(old.pathname, '/v0.5')
})

test('插件跳转可逆，主题路径和宿主参数不受影响', () => {
  const before = new URL('https://node.example/v0.5/home?lang=zh')
  const position = { ...readPosition(before), w652207: '/read?x=1&y=2#next' }
  const after = writePosition(before, position)
  assert.equal(after.pathname, before.pathname)
  assert.equal(after.searchParams.get('lang'), 'zh')
  assert.deepEqual(readPosition(after), position)
  assert.equal(readPosition(before).w652207, '/')
})

test('新路径优先，旧格式只支持简单 pathname，超出约定保持原始链接', () => {
  assert.equal(readPosition(new URL('https://node.example/v0.5/new?theme=%2Fold')).theme, '/new')
  for (const input of ['/another', '/v0.50', '/v0.5?theme=%2Fread%3Fx%3D1', '/v0.5?theme=%2F%2Fother', '/v0.5?theme=%2F..']) {
    assert.throws(() => readPosition(new URL(input, 'https://node.example')), /保留原链接/)
  }
})
