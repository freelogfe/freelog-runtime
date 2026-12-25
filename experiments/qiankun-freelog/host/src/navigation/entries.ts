// 两种 state 有不同的所有者。History 的 state 交给应用路由器，Navigation 的 state 单独保存。
export interface Entry {
  href: string
  state: unknown
  data?: unknown
  key: string
  id: string
}

export function newEntry(href: string, state: unknown, key: string = crypto.randomUUID()): Entry {
  return { href, state: structuredClone(state), key, id: crypto.randomUUID() }
}

// 浏览器整页导航会重新启动路由器。宿主把链接转换成同文档遍历，需要保留库判断方向的元数据。
// 只在运行时合成条目时使用，不改写应用自己的 pushState / replaceState。
export function routeState(previous: unknown, from: string, to: string, replace: boolean) {
  if (!previous || typeof previous !== 'object') return null
  const state = previous as Record<string, unknown>
  const delta = replace ? 0 : 1
  if (typeof state.idx === 'number') {
    return { idx: state.idx + delta, usr: null, key: crypto.randomUUID() }
  }
  if (typeof state.position === 'number' && typeof state.current === 'string' && 'back' in state && 'forward' in state) {
    const path = (url: string) => {
      const { pathname, search, hash } = new URL(url)
      return pathname + search + hash
    }
    return {
      position: state.position + delta, back: replace ? state.back : path(from),
      current: path(to), forward: replace ? state.forward : null, replaced: replace,
    }
  }
  return null
}

// 这是实验网关的路径策略。只接受同源 SPA 页面，不能把 HTML、登录页或资源包当作插件路由。
export function localPage(value: string | URL, base: string) {
  const url = new URL(value, base)
  if (url.origin !== new URL(base).origin || !/^https?:$/.test(url.protocol) || url.username || url.password) {
    throw new DOMException('跨源导航须交给宿主', 'SecurityError')
  }
  const path = decodeURIComponent(url.pathname)
  if (/^\/(?:api|r|apps|assets|login|register|oauth)(?:\/|$)/i.test(path) || /\/[^/]+\.[a-z0-9]+$/i.test(path)) {
    throw new DOMException('目标需要独立文档或宿主处理', 'NotSupportedError')
  }
  return url.href
}
