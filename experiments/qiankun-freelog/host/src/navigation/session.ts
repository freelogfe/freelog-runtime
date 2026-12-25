// 每个挂载实例持有一份同源的 SPA 会话。宿主永远不调用真实 history 去“撤销”插件的提交。
import { createLocalNavigation } from './api.ts'
import { localPage, newEntry, routeState, type Entry } from './entries.ts'

export interface SessionOptions {
  initial?: string
  remount?: (url: string) => Promise<void>
  report?: (message: string) => void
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
  options: SessionOptions = {},
) {
  const entries: Entry[] = [newEntry(localPage(options.initial ?? '/', origin), null)]
  let index = 0
  let currentState: unknown = null
  let active = true
  let disposed = false
  const pending = new Map<ReturnType<typeof setTimeout>, (() => void) | undefined>()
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

  function commit(replace: boolean, state: unknown, value?: string | URL | null, data?: unknown) {
    requireActive()
    const href = value == null || value === '' ? current() : resolve(value)
    // 序列化失败必须发生在改变游标、丢弃前进记录之前。
    const from = entries[index]
    const entry = newEntry(href, state, replace ? from.key : undefined)
    entry.data = data
    currentState = structuredClone(entry.state)
    if (replace) entries[index] = entry
    else {
      entries.splice(index + 1, entries.length, entry)
      index++
    }
    api.changed(from, replace ? 'replace' : 'push')
    // pushState / replaceState 后由调用方路由器通知组件，不能再派发一次 popstate。
  }

  function enqueue(work: () => void, cancel?: () => void) {
    requireActive()
    const timer = setTimeout(() => {
      pending.delete(timer)
      if (active) work()
    }, 0)
    pending.set(timer, cancel)
  }

  function remount() {
    requireActive()
    if (!options.remount) throw new DOMException('当前宿主未提供局部刷新', 'NotSupportedError')
    return options.remount(current())
  }
  function reload() {
    void remount().catch(error => options.report?.(String(error)))
  }
  function notify(oldURL: string) {
    const change = { oldURL, newURL: current(), state: currentState }
    if (hashChanged && new URL(oldURL).hash !== new URL(change.newURL).hash) {
      enqueue(() => hashChanged(change))
    }
    publish(change)
  }
  function move(next: number) {
    if (next < 0 || next >= entries.length || next === index) return
    const from = entries[index]
    index = next
    currentState = structuredClone(entries[index].state)
    api.changed(from, 'traverse')
    notify(from.href)
  }
  function go(delta = 0) {
    requireActive()
    const distance = Math.trunc(Number(delta))
    if (!distance) return reload()
    enqueue(() => {
      // 在任务执行时计算目标，连续两次 back 才能走两步。
      move(index + distance)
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

  function write(href: string, replace: boolean, data?: unknown) {
    const oldURL = current()
    commit(replace, routeState(currentState, oldURL, href, replace), href, data)
    notify(oldURL)
  }
  const api = createLocalNavigation({
    current() { requireActive(); return entries[index] },
    all() { requireActive(); return entries },
    write, reload: remount,
    jump(entry) {
      return new Promise<void>((done, reject) => {
        const cancel = () => reject(new DOMException('目标已失效', 'AbortError'))
        enqueue(() => {
          const next = entries.indexOf(entry)
          if (next < 0) return cancel()
          move(next)
          done()
        }, cancel)
      })
    },
  })

  // 对 Location 导航采用明确的 SPA 语义：同源跳转转为本实例的导航，不请求新 HTML。
  function navigate(value: string | URL, replace = false) {
    requireActive()
    const newURL = localPage(value, current())
    function apply() {
      const oldURL = current()
      if (newURL === oldURL) return
      write(newURL, replace)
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
    pending.forEach((cancel, timer) => {
      clearTimeout(timer)
      cancel?.()
    })
    pending.clear()
  }
  return {
    history, location, navigation: api.navigation,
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
