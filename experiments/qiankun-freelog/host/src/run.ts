import type { AppSDK, CatalogNode, RunCatalog, PackageReport } from '../../shared/contracts.ts'
import { loadMicroApp, type SandboxConfiguration } from 'qiankun'
import { availablePlugins, validateCatalog, directPlugin, localBuild, packageBase } from '../../shared/catalog.ts'
import { isolateNavigation } from './navigation/isolation.ts'
import { showNavigationLab } from './navigation/demo.ts'
import { showDomLab } from './dom/demo.ts'

type Dispose = () => Promise<void>

// 一份作品可以挂载多次。按实际容器记录实例关系，不能用作品 ID 或 NID 充当实例 ID。
class Branch {
  children = new Map<HTMLElement, Dispose>()
  closed = false
  readonly container?: HTMLElement

  constructor(container?: HTMLElement) {
    this.container = container
  }

  async close() {
    this.closed = true
    for (const dispose of [...this.children.values()].reverse()) await dispose()
  }

  checkSlot(slot: HTMLElement, current?: Dispose) {
    if (this.closed) throw Error('父应用已关闭')
    if (!slot.isConnected || (this.container && (slot === this.container || !this.container.contains(slot)))) {
      throw Error('挂载容器不属于当前应用')
    }
    for (const used of this.children.keys()) {
      if (used === slot && current && this.children.get(slot) === current) continue
      if (used.contains(slot) || slot.contains(used)) throw Error('挂载位置与已有子应用重叠')
    }
  }
}

export type Metric = 'native' | 'fetches' | 'checks' | 'html' | 'js' | 'css'
type NativeEvent = { type: 'media-off' } | { type: 'snapshot'; count: number }
  | { type: 'delivery'; nid: string; name: string; bytes: number; status: number }

// Vue 开发版会安排一次延迟的 DevTools 探测。路由销毁不会触发宿主的会话 abort，
// 因此由应用的隔离插件在 dispose 阶段清理。普通 unmount 后沙盒仍可复用。
export function developmentTimers(): SandboxConfiguration {
  const timers = new Set<number>()
  function dispose() {
    timers.forEach(id => window.clearTimeout(id))
    timers.clear()
  }
  const globals = {
    setTimeout(fn: TimerHandler, delay?: number, ...args: unknown[]) {
      if (typeof fn !== 'function') return window.setTimeout(fn, delay, ...args)
      const id = window.setTimeout(() => {
        timers.delete(id)
        Reflect.apply(fn, window, args)
      }, delay)
      timers.add(id)
      return id
    },
    clearTimeout(id: number) {
      timers.delete(id)
      window.clearTimeout(id)
    },
  }
  return { globals, plugins: [{ name: 'vue-devtools-timers', dispose }] }
}

export async function json<T = unknown>(path: string | URL, options: RequestInit = {}): Promise<T> {
  const res = await fetch(path, { cache: 'no-store', ...options })
  const data = await res.json()
  if (!res.ok) throw new Error(data.error || 'HTTP ' + res.status)
  return data
}

export function createRun(
  catalog: RunCatalog,
  log: (action: string, info: string) => void,
  count: (key: Metric, value?: number) => void,
  onExpired: (error: Error) => void,
) {
  const root = validateCatalog(catalog)
  const plugins = availablePlugins(catalog, root)
  const host = new Branch()
  const controller = new AbortController()
  const { signal } = controller
  const prefix = '/r/' + catalog.id
  let serial = 0
  const media = new AbortController()
  let events: EventSource | undefined
  function watchMedia() {
    signal.throwIfAborted()
    if (!events) {
      events = new EventSource(prefix + '/events')
      events.onmessage = event => {
        if (signal.aborted) return
        const update: NativeEvent = JSON.parse(event.data)
        if (update.type === 'snapshot') count('native', update.count)
        if (update.type === 'media-off') media.abort()
        if (update.type === 'delivery') {
          count('native')
          log('原生 ' + update.status, update.nid + ' · ' + update.name + ' · ' + update.bytes + ' B')
        }
      }
      events.onerror = () => {
        events?.close()
        if (!signal.aborted) onExpired(Error('网关通知中断，请重新验证'))
      }
    }
    return media.signal
  }
  const release = () => json(prefix + '/close', { method: 'DELETE', keepalive: true })
    .catch(e => log('回收失败', e.message))

  async function readStylesheet(url: URL) {
    signal.throwIfAborted()
    const res = await fetch(url, { signal, cache: 'no-store' })
    if (!res.ok) throw Error((await res.json()).error)
    if (res.headers.get('content-type') !== 'application/octet-stream') throw Error('非预期的响应')
    return res.arrayBuffer()
  }

  async function get<T>(request: Promise<T>): Promise<T> {
    try {
      const result = await request
      signal.throwIfAborted()
      return result
    } catch (error) {
      if (!signal.aborted) onExpired(error instanceof Error ? error : Error(String(error)))
      throw error
    }
  }

  async function mount(node: CatalogNode, container: HTMLElement, parent: Branch, depth: number): Promise<Dispose> {
    parent.checkSlot(container)
    // 插槽的生命周期长于某次加载。局部刷新后，父应用原来拿到的释放函数仍须卸载新实例。
    let stop: Dispose | undefined
    let closing: Promise<void> | undefined
    let pending: Promise<void>
    async function replace(initial: string) {
      await stop?.()
      stop = undefined
      if (closing || parent.closed) throw Error('插件已关闭')
      stop = await load(node, container, parent, depth, dispose, initial, remount)
    }
    function remount(url: string) {
      if (closing || parent.closed || signal.aborted) return Promise.reject(Error('父应用已关闭'))
      pending = pending.then(() => replace(url))
      return pending
    }
    async function closeSlot() {
      await pending.catch(() => {})
      await stop?.()
      parent.children.delete(container)
    }
    const dispose = () => closing ??= closeSlot()
    parent.children.set(container, dispose)
    pending = replace('/')
    try {
      await pending
      return dispose
    } catch (error) {
      await dispose()
      throw error
    }
  }

  async function load(node: CatalogNode, container: HTMLElement, parent: Branch, depth: number,
    disposeSlot: Dispose, initial: string, remount: (url: string) => Promise<void>): Promise<Dispose> {
    // This check runs outside qiankun even on a hit in the module/instance pool.
    count('checks')
    await get(json(prefix + '/check', { signal }))
    signal.throwIfAborted()
    // 等待授权期间，父级可能已关闭，或者另一次挂载已占用同一插槽。
    parent.checkSlot(container, disposeSlot)
    const branch = new Branch(container)
    const name = 'fl-' + node.nid + '-' + (++serial)
    const packageEntry = new URL(packageBase(catalog, node) + 'index.html', location.origin)
    const build = localBuild(catalog, node)
    const development = import.meta.env.DEV && build === 'theme' ? developmentTimers() : {}
    let lab: ReturnType<typeof showNavigationLab> | undefined
    const report = (reason: string) => {
      lab?.notice(reason)
      log('导航', name + ' · ' + reason)
    }
    let view: WindowProxy | undefined
    let removeDomLab: Dispose | undefined
    let createDomLab: (() => Dispose) | undefined
    const navigation = isolateNavigation({ initial, remount, report, native: node === root, inspect(value, compartment) {
      if (node === root) return
      view = value
      createDomLab = () => showDomLab(container, compartment, build === 'theme', name)
    } })
    const entry = import.meta.env.DEV
      ? new URL('/apps/' + build + '/', location.origin)
      : packageEntry
    const sdk = Object.freeze<AppSDK>({
      self: Object.freeze({ ...node, instance: name, exhibitId: catalog.exhibitId }),
      depth,
      watchMedia,
      plugins: Object.freeze(plugins.filter(n => n.parentNid === node.nid)
        .map(n => Object.freeze({ nid: n.nid, title: n.articleName }))),
      mountPlugin(nid, slot) {
        signal.throwIfAborted()
        return mount(directPlugin(plugins, node.nid, nid), slot, branch, depth + 1)
      },
      async readPackage() {
        if (import.meta.env.DEV && catalog.mode === 'fixture') {
          const page = await fetch(entry, { signal })
          if (!page.ok) throw Error('无法读取 Vite 开发入口')
          const bytes = (await page.arrayBuffer()).byteLength
          return { assets: [{ name: 'index.html', bytes }], cached: false, nid: node.nid, versionId: node.versionId }
        }
        const report = await get(json<PackageReport>(new URL('report.json', packageEntry), { signal }))
        if (report.nid !== node.nid || report.versionId !== node.versionId) throw Error('验包身份不符')
        log(report.cached ? '复用摘要' : '检查文件', node.nid + ' · ' + report.assets.length + ' 个文件')
        return report
      },
      readStylesheet: () => get(readStylesheet(new URL('stylesheet.bin', packageEntry))),
    })
    // 展品由宿主按需挂载。第一个参数决定装什么、装在哪、交给应用哪些能力。
    // 按钮可以反复打开同一插件，所以把名称与本次实例绑定，保存句柄后再等挂载完成。
    const handle = loadMicroApp(
      { name, entry: entry.href, container, props: { sdk } },
      {
        sandbox: {
          styleIsolation: true,
          ...development,
          // 根主题独占浏览器业务路径。任意深度的新插件都获得全新的导航会话。
          plugins: [...(development.plugins ?? []), navigation],
        },
        // 进入 fetch 之前，框架可能已经命中缓存。授权预检放在 loadMicroApp 之前；
        // 这里负责核对包根，保留 init 中的信号和请求选项，浏览器原生资源由网关验权。
        async fetch(input, init) {
          signal.throwIfAborted()
          count('fetches')
          const url = new URL(input instanceof Request ? input.url : input, location.href)
          if (!url.href.startsWith(new URL('.', entry).href)) throw Error('资源越出当前包目录')
          const ext = url.pathname.split('.').pop()
          if (ext === 'html' || ext === 'js' || ext === 'css') count(ext)
          const response = await fetch(input, init)
          if (response.status === 410 && !signal.aborted) onExpired(Error('会话已结束'))
          return response
        },
      },
    )
    // 先回收所有后代，再销毁这个实例。刷新也必须遵循同样的顺序。
    async function unload() {
      await branch.close()
      try {
        lab?.remove()
        await removeDomLab?.().catch(error => log('实验回收失败', name + ' · ' + String(error)))
        await handle.unload()
        log('销毁', name)
      } catch (error) {
        log('销毁失败', name + ' · ' + (error instanceof Error ? error.message : String(error)))
      }
    }
    let closing: Promise<void> | undefined
    const dispose = () => closing ??= unload()
    try {
      await handle.mountPromise
      signal.throwIfAborted()
      if (branch.closed) throw Error('挂载已取消')
      log('挂载', name + ' · ' + node.versionId)
      if (view && catalog.mode === 'fixture') {
        lab = showNavigationLab(container, view, build === 'theme', name)
        removeDomLab = createDomLab?.()
      }
      return dispose
    } catch (error) {
      await dispose()
      throw error
    }
  }

  return {
    mount: (container: HTMLElement) => mount(root, container, host, 1),
    async stopMedia() {
      await json(prefix + '/media-off', { method: 'POST' })
      media.abort()
    },
    release,
    async close() {
      controller.abort()
      events?.close()
      media.abort()
      const closing = release()
      await host.close()
      await closing
    },
  }
}
