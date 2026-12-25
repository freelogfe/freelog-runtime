import assert from 'node:assert/strict'
import { test } from 'node:test'
import { setTimeout as wait } from 'node:timers/promises'
import { createSessionHistory } from '../host/src/navigation/session.ts'

const origin = 'https://demo.test'
function session() {
  const changes = []
  const instance = createSessionHistory(origin, event => changes.push(event))
  return { ...instance, changes }
}

test('History 保持同步写入、相对 URL 和 state 快照，遍历异步通知且不共享游标', async () => {
  const a = session()
  const b = session()
  const savedLocation = a.location
  const input = { data: [1] }
  a.history.pushState(input, '', '/songs/1')
  input.data.push(2)
  assert.deepEqual(a.history.state.data, [1])
  a.history.pushState({ id: 2 }, '', '2')
  a.history.replaceState({ id: 3 }, '', '?song=3#id')
  assert.equal(a.history.length, 3)
  assert.equal(savedLocation.href, origin + '/songs/2?song=3#id')
  assert.equal(savedLocation.pathname, '/songs/2')
  assert.equal(savedLocation.hash, '#id')
  assert.equal(b.history.length, 1)
  assert.equal(b.location.href, origin + '/')
  assert.deepEqual(a.changes, [])
  a.history.back()
  a.history.back()
  await Promise.resolve()
  assert.equal(a.changes.length, 0)
  await wait(20)
  assert.deepEqual(a.changes.map(e => e.state), [{ data: [1] }, null])
  a.history.go(2)
  await wait(20)
  assert.deepEqual(a.history.state, { id: 3 })
  assert.equal(b.changes.length, 0)
})

test('后退后分叉，失败写入和越界遍历不破坏历史', async () => {
  const { history, location, changes } = session()
  history.pushState(1, '', '/one')
  history.back()
  await wait(15)
  assert.throws(() => history.pushState(2, '', '//other.test'), { name: 'SecurityError' })
  assert.throws(() => history.replaceState(() => {}, '', '/bad'), { name: 'DataCloneError' })
  history.forward()
  await wait(15)
  assert.equal(history.state, 1)
  history.back()
  await wait(15)
  history.pushState(2, '', '/two')
  history.forward()
  await wait(15)
  assert.equal(location.pathname, '/two')
  assert.equal(changes.length, 3)
  assert.equal(history.length, 2)
})

test('Location 同源路径和 hash 使用局部导航，不允许整页刷新或跨源跳转', async () => {
  const { history, location, changes } = session()
  location.assign('/read?a=1')
  await wait(15)
  location.hash = 'page'
  await wait(15)
  assert.equal(location.toString(), origin + '/read?a=1#page')
  assert.equal(history.length, 3)
  location.replace('/recent')
  await wait(15)
  assert.equal(history.length, 3)
  assert.equal(changes[2].oldURL, origin + '/read?a=1#page')
  assert.equal(changes[2].newURL, origin + '/recent')
  assert.throws(() => location.assign('https://other.test/login'), { name: 'SecurityError' })
  assert.throws(() => location.reload(), { name: 'NotSupportedError' })
  assert.throws(() => history.go(0), { name: 'NotSupportedError' })
})

test('Location 片段同步变化，hashchange 延后，pushState 改片段不触发事件', async () => {
  const events = []
  const local = createSessionHistory(origin, () => events.push('pop'), () => events.push('hash'))
  local.location.hash = 'verse'
  assert.equal(local.location.hash, '#verse')
  assert.deepEqual(events, ['pop'])
  await Promise.resolve()
  assert.deepEqual(events, ['pop'])
  await wait(15)
  local.history.pushState({}, '', '#next')
  await wait(15)
  assert.deepEqual(events, ['pop', 'hash'])
})

test('Navigation 与 History 共用游标，两种 state 分开保存，replace 保留 key', async () => {
  const { history, navigation, location } = session()
  history.replaceState({ idx: 0 }, '', '/')
  const first = navigation.currentEntry
  const state = { from: 'library' }
  const result = navigation.navigate('/version', { state })
  state.from = 'changed'
  assert.equal((await result.committed).url, origin + '/version')
  const second = await result.finished
  assert.deepEqual(second.getState(), { from: 'library' })
  assert.equal(history.state.idx, 1)
  const replaced = await navigation.navigate('/parent', { history: 'replace' }).finished
  assert.equal(replaced.key, second.key)
  assert.notEqual(replaced.id, second.id)
  assert.equal(second.index, -1)
  assert.equal(history.length, 2)
  await navigation.traverseTo(first.key).finished
  assert.equal(location.pathname, '/')
  assert.equal(navigation.canGoForward, true)
  await navigation.forward().finished
  assert.equal(location.pathname, '/parent')
  assert.equal(navigation.entries().length, 2)
})

test('可取消的局部导航、拒绝跨源与独立文档、销毁时中断异步遍历', async () => {
  const { navigation, history, dispose } = session()
  navigation.addEventListener('navigate', e => e.preventDefault(), { once: true })
  await assert.rejects(navigation.navigate('/version').finished, { name: 'AbortError' })
  await assert.rejects(navigation.navigate('//outside.invalid/').finished, { name: 'SecurityError' })
  for (const path of ['/api.html', '/login', '/r/123/file', '/api/open', '/assets/app.js']) {
    await assert.rejects(navigation.navigate(path).finished, { name: 'NotSupportedError' })
  }
  assert.equal(history.length, 1)
  history.pushState(null, '', '/parent')
  const pending = navigation.back()
  dispose()
  await assert.rejects(pending.finished, { name: 'AbortError' })
})

test('三种刷新调用都交给宿主重建当前插件', async () => {
  const requests = []
  const { location, history, navigation } = createSessionHistory(origin, () => {}, undefined, {
    initial: '/lines/2?lang=zh#verse',
    remount: async href => { requests.push(href) },
  })
  location.reload()
  history.go(0)
  await navigation.reload().finished
  assert.deepEqual(requests, Array(3).fill(origin + '/lines/2?lang=zh#verse'))
})

test('暂停取消排队的遍历，继续保留本实例位置，最终卸载不可重启', async () => {
  const a = session()
  a.history.pushState(null, '', '/saved')
  a.history.back()
  a.pause()
  await wait(15)
  assert.equal(a.changes.length, 0)
  a.resume()
  assert.equal(a.location.pathname, '/saved')
  a.history.back()
  a.dispose()
  a.resume()
  await wait(15)
  assert.equal(a.changes.length, 0)
  assert.throws(() => a.history.pushState(null, '', '/late'), { name: 'InvalidStateError' })
})
