// 每个挂载实例持有一份同源的 SPA 会话。宿主永远不调用真实 history 去“撤销”插件的提交。
interface Entry {
  href: string
  state: unknown
}
export interface Traversal {
  oldURL: string
  newURL: string
  state: unknown
}

export function createSessionHistory(
  origin: string,
  publish: (change: Traversal) => void,
  hashChanged?: (change: Traversal) => void,
) {
  const entries: Entry[] = [{ href: new URL('/', origin).href, state: null }]
  let index = 0
  let currentState: unknown = null
  let active = true
  let disposed = false
  const pending = new Set<ReturnType<typeof setTimeout>>()
  const current = () => {
    if (disposed) throw new DOMException('插件路由已销毁', 'InvalidStateError')
    return entries[index].href
  }

  function requireActive() {
    if (!active) throw new DOMException('插件路由已停止', 'InvalidStateError')
  }
  function resolve(value: string | URL) {
    const url = new URL(value, current())
    if (url.origin !== origin || url.username || url.password || !/^https?:$/.test(url.protocol)) {
      throw new DOMException('插件路由必须在当前源内', 'SecurityError')
    }
    return url.href
  }

  function commit(replace: boolean, state: unknown, value?: string | URL | null) {
    requireActive()
    const href = value == null || value === '' ? current() : resolve(value)
    // 序列化失败必须发生在改变游标、丢弃前进记录之前。
    const entry = { href, state: structuredClone(state) }
    currentState = structuredClone(entry.state)
    if (replace) entries[index] = entry
    else {
      entries.splice(index + 1, entries.length, entry)
      index++
    }
    // pushState / replaceState 后由调用方路由器通知组件，不能再派发一次 popstate。
  }

  function enqueue(work: () => void) {
    requireActive()
    const timer = setTimeout(() => {
      pending.delete(timer)
      if (active) work()
    }, 0)
    pending.add(timer)
  }

  function reload(): never {
    throw new DOMException('虚拟路由没有独立文档，无法刷新', 'NotSupportedError')
  }
  function notify(oldURL: string) {
    const change = { oldURL, newURL: current(), state: currentState }
    if (hashChanged && new URL(oldURL).hash !== new URL(change.newURL).hash) {
      enqueue(() => hashChanged(change))
    }
    publish(change)
  }
  function go(delta = 0) {
    requireActive()
    const distance = Math.trunc(Number(delta))
    if (!distance) return reload()
    enqueue(() => {
      // 在任务执行时计算目标，连续两次 back 才能走两步。
      const next = index + distance
      if (next < 0 || next >= entries.length) return
      const oldURL = current()
      index = next
      currentState = structuredClone(entries[index].state)
      notify(oldURL)
    })
  }

  const history = {
    get length() { return entries.length },
    get state() { return currentState },
    scrollRestoration: 'auto',
    back: () => go(-1),
    forward: () => go(1),
    go,
    pushState: (state: unknown, _title: string, url?: string | URL | null) => commit(false, state, url),
    replaceState: (state: unknown, _title: string, url?: string | URL | null) => commit(true, state, url),
  } satisfies History

  // 对 Location 导航采用明确的 SPA 语义：同源跳转转为本实例的导航，不请求新 HTML。
  function navigate(value: string | URL, replace = false) {
    requireActive()
    const newURL = resolve(value)
    function apply() {
      const oldURL = current()
      if (newURL === oldURL) return
      commit(replace, null, newURL)
      notify(oldURL)
    }
    // Chromium 中单独设置 hash 在当前任务中更新地址和发出 popstate，hashchange 稍后到达。
    if (newURL.split('#')[0] === current().split('#')[0]) apply()
    else enqueue(apply)
  }

  // 对象身份保持不变。ESM 和路由库可以长时间持有 location 引用。
  const location = {
    get href() { return current() },
    set href(value: string) { navigate(value) },
    get origin() { return origin },
    assign: (value: string | URL) => navigate(value),
    replace: (value: string | URL) => navigate(value, true),
    reload,
    toString: current,
  }
  for (const key of ['protocol', 'host', 'hostname', 'port', 'pathname', 'search', 'hash'] as const) {
    Object.defineProperty(location, key, {
      enumerable: true,
      get: () => new URL(current())[key],
      set(value: string) {
        const url = new URL(current())
        url[key] = value
        navigate(url)
      },
    })
  }

  function pause() {
    active = false
    pending.forEach(timer => clearTimeout(timer))
    pending.clear()
  }
  return {
    history, location,
    pause,
    resume() { if (!disposed) active = true },
    dispose() {
      pause()
      disposed = true
      entries.length = 0
      currentState = null
    },
  }
}
