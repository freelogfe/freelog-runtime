// E1/E2/E6 仅供本地教学。prepare 不触碰容器，挂载和释放按位置串行。
export function lifetime() {
  const cleaners = []
  let closed
  return {
    onClose(fn) {
      if (closed) throw Error('清理期禁止登记')
      cleaners.push(fn)
    },
    close() {
      return closed ??= Promise.resolve().then(async () => {
        const errors = []
        for (const fn of cleaners.reverse()) {
          try { await fn() } catch (e) { errors.push(e) }
        }
        cleaners.length = 0
        if (errors.length) throw new AggregateError(errors, '清理失败')
      })
    }
  }
}

export function registry() {
  const entries = new Map(), slots = new WeakMap()
  return {
    register(name, prepare) {
      if (entries.has(name)) throw Error('重复注册 ' + name)
      entries.set(name, prepare)
    },
    slot(root) {
      if (slots.has(root)) return slots.get(root)
      let current, shown, tail = Promise.resolve(), count = 0
      const slot = {
        get id() { return shown?.ticket.id },
        open(name, props = {}) {
          const prepare = entries.get(name)
          if (name !== null && !prepare) throw Error('未知应用 ' + name)
          const prior = current
          const ticket = current = { id: ++count, controller: new AbortController() }
          const signal = ticket.controller.signal
          const valid = () => current === ticket && !signal.aborted
          // 先把这次意图排进队列，再触发可能同步重入的 abort 监听。
          const ready = Promise.resolve().then(() =>
            valid() && prepare ? prepare(signal) : null
          ).then(factory => ({ factory }), error => ({ error, failed: true }))
          const cancelled = new Promise(ok =>
            signal.addEventListener('abort', () => ok(null), { once: true }))
          const run = async () => {
            if (!valid()) return false
            const last = shown
            shown = null
            if (last) await last.life.close()
            if (!valid()) return false
            if (name === null) return true
            const result = await Promise.race([ready, cancelled])
            if (!valid()) return false
            if (result.failed) throw result.error
            const life = lifetime()
            try {
              const instance = await result.factory({
                root, props, signal, valid, onClose: life.onClose
              })
              if (instance.dispose) life.onClose(() => instance.dispose())
              if (valid()) await instance.bootstrap?.()
              if (valid()) {
                life.onClose(() => instance.unmount())
                await instance.mount()
              }
              if (!valid()) { await life.close(); return false }
              shown = { instance, ticket, life }
              return true
            } catch (error) {
              try { await life.close() }
              catch (cleanup) {
                if (cleanup !== error) throw new AggregateError([error, cleanup])
              }
              throw error
            }
          }
          const result = tail.then(run)
          tail = result.catch(() => {})
          prior?.controller.abort()
          return result
        },
        close() { return slot.open(null) }
      }
      slots.set(root, slot)
      return slot
    }
  }
}
