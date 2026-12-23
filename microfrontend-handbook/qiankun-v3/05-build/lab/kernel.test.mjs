import test from 'node:test'
import assert from 'node:assert/strict'
import { registry, lifetime } from './kernel.mjs'
import { pages } from './history.mjs'

test('两个位置独立，同一位置只有一条提交队列', async () => {
  const book = registry(), root = {}
  const left = book.slot(root), right = book.slot({})
  assert.equal(left, book.slot(root))
  const trace = []
  book.register('r', async () => ctx => ({
    mount() { trace.push('+' + ctx.props.id) },
    unmount() { trace.push('-' + ctx.props.id) }
  }))
  assert.throws(() => book.register('r', () => {}))
  await left.open('r', { id: 'A' })
  await right.open('r', { id: 'B' })
  await left.open('r', { id: 'N' })
  assert.deepEqual(trace, ['+A', '+B', '-A', '+N'])
  await left.close()
  await left.close()
  await right.close()
  assert.deepEqual(trace.slice(4), ['-N', '-B'])
})

test('准备工作忽略取消时，也可开始下一次提交', async () => {
  const book = registry(), slot = book.slot({})
  const gate = Promise.withResolvers(), started = Promise.withResolvers()
  book.register('slow', async () => { started.resolve(); return gate.promise })
  book.register('ok', () => () => ({ mount(){}, unmount(){} }))
  const slow = slot.open('slow')
  await started.promise
  assert.equal(await slot.open('ok'), true)
  assert.equal(await slow, false)
  gate.reject(Error('迟到的失败'))
  assert.equal(slot.id, 2)
})

test('正在进行的挂载必须先释放，后继才能接手', async () => {
  const book = registry(), slot = book.slot({})
  const gate = Promise.withResolvers(), started = Promise.withResolvers()
  const log = []
  book.register('slow', () => () => ({
    mount() { started.resolve(); log.push('A'); return gate.promise },
    unmount() { log.push('release') }
  }))
  book.register('ok', () => () => ({ mount() { log.push('B') }, unmount(){} }))
  const first = slot.open('slow')
  await started.promise
  const next = slot.open('ok')
  assert.deepEqual(log, ['A'])
  gate.resolve()
  assert.deepEqual(await Promise.all([first, next]), [false, true])
  assert.deepEqual(log, ['A', 'release', 'B'])
})

test('挂载抛错仍执行逆序清理并允许重试', async () => {
  const book = registry(), slot = book.slot({}), log = []
  book.register('broken', () => ctx => {
    ctx.onClose(() => log.push('root'))
    return {
      mount() { ctx.onClose(() => log.push('event')); throw Error('broken') },
      unmount() { log.push('component') }, dispose() { log.push('world') }
    }
  })
  await assert.rejects(slot.open('broken'), /broken/)
  assert.deepEqual(log, ['event','component','world','root'])
  assert.equal(await slot.close(), true)
})
test('清理错误可见，仍继续清理，重复 close 返回同一结果', async () => {
  const life = lifetime(), log = []
  life.onClose(() => log.push('done'))
  life.onClose(() => { throw Error('once') })
  assert.equal(life.close(), life.close())
  await assert.rejects(life.close(), AggregateError)
  assert.deepEqual(log, ['done'])
})
test('私有历史拒绝旧守卫并在分叉时截断', async () => {
  const log = [], stack = pages(7, value => log.push(value))
  const guard = Promise.withResolvers()
  const old = stack.push(8, () => guard.promise)
  await stack.push(9)
  guard.resolve(true)
  assert.equal(await old, false)
  stack.go(-1)
  await stack.push(10)
  stack.go(1)
  assert.deepEqual(log, [9,7,10])
  assert.equal(stack.read(), 10)
})
test('初始化失败释放环境，不调用从未开始的业务卸载', async () => {
  const book = registry(), slot = book.slot({}), log = []
  book.register('init', () => ctx => {
    ctx.onClose(() => log.push('slot'))
    return {
      async bootstrap() { throw Error('bootstrap') },
      mount() { log.push('mount') },
      unmount() { log.push('unmount') },
      dispose() { log.push('dispose') }
    }
  })
  await assert.rejects(slot.open('init'), /bootstrap/)
  assert.deepEqual(log, ['dispose', 'slot'])
  assert.equal(await slot.close(), true)
})
