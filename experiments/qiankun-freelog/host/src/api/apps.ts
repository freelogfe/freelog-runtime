import type { AppConfiguration, LoadableApp } from 'qiankun'
import { directPlugin, packageBase, validateCatalog } from '../../../shared/catalog.ts'
import type { AppSDK, PackageReport, RunCatalog, UpdateProps } from '../../../shared/contracts.ts'
import { developmentTimers, json } from '../run.ts'
import { isolateNavigation } from '../navigation/isolation.ts'
import type { Log } from './lesson.ts'

// 教学页只有本地对照。复用展品实验的真实包路径、会话 Cookie 与预检，不传任何登录凭据。
export async function openApps(log: Log) {
  const run = await json<RunCatalog>('/api/open?mode=fixture&account=A&revision=1', { method: 'POST' })
  const prefix = '/r/' + run.id
  const root = validateCatalog(run)
  const plugin = directPlugin(run.nodes, root.nid, 'track')
  const media = new AbortController()
  window.addEventListener('pagehide', event => {
    if (event.persisted) return
    media.abort()
    void fetch(prefix + '/close', { method: 'DELETE', keepalive: true }).catch(() => {})
  }, { once: true })

  function describe(kind: 'theme' | 'plugin', container: HTMLElement, name: string) {
    const node = kind === 'theme' ? root : plugin
    const base = packageBase(run, node)
    const entry = new URL(import.meta.env.DEV ? '/apps/' + kind + '/' : base + 'index.html', location.origin)
    const sdk: AppSDK = {
      self: { ...node, exhibitId: run.exhibitId, instance: container.id },
      // 本页一次只研究指定应用，避免 Vue 自动启动全部嵌套插件。
      plugins: [],
      async mountPlugin() { throw Error('嵌套挂载请使用展品实验') },
      watchMedia: () => media.signal,
      async readPackage() {
        if (!import.meta.env.DEV) return json<PackageReport>(base + 'report.json')
        const res = await fetch(entry)
        if (!res.ok) throw Error('无法读取开发入口')
        return { nid: node.nid, versionId: node.versionId, cached: false,
          assets: [{ name: 'index.html', bytes: (await res.arrayBuffer()).byteLength }] }
      },
      async readStylesheet() {
        const res = await fetch(base + 'stylesheet.bin')
        if (!res.ok) throw Error('样式复核失败')
        return res.arrayBuffer()
      },
    }
    // loader 通知“框架正在装载”，它不能代替等待 mountPromise 或错误处理。
    const app: LoadableApp<UpdateProps> = {
      name, entry: entry.href, container, props: { sdk, message: '首次挂载 · ' + container.id },
      loader: loading => log('loader', name + ' · ' + loading),
    }
    // API 课的地址栏已经由 A 的 hash 规则使用，两个示例应用都作为嵌入内容。
    const development = import.meta.env.DEV && kind === 'theme' ? developmentTimers() : {}
    const configuration: AppConfiguration = {
      sandbox: {
        styleIsolation: true,
        ...development,
        plugins: [...(development.plugins ?? []), isolateNavigation()],
      },
      async fetch(input, init) {
        const url = new URL(input instanceof Request ? input.url : input, location.href)
        if (!url.href.startsWith(new URL('.', entry).href)) throw Error('资源越出包根')
        if (url.href === entry.href) log('fetch', name + ' · 入口')
        return fetch(input, init)
      },
    }
    return { app, sdk, configuration }
  }

  return { describe, check: () => json(prefix + '/check') }
}
