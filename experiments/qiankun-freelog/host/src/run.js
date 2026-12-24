import { loadMicroApp } from 'qiankun'
import { validateCatalog, directPlugin, packageBase } from '../../shared/catalog.js'

export async function json(path, options = {}) {
  const res = await fetch(path, { cache: 'no-store', ...options })
  const data = await res.json()
  if (!res.ok) throw new Error(data.error || 'HTTP ' + res.status)
  return data
}

export function createRun(catalog, log, count, onExpired) {
  const root = validateCatalog(catalog)
  const handles = []
  const controller = new AbortController()
  const { signal } = controller
  const prefix = '/r/' + catalog.id
  let serial = 0
  const release = () => json(prefix + '/close', { method: 'DELETE', keepalive: true })
    .catch(e => log('回收失败', e.message))

  async function get(path, binary = false) {
    signal.throwIfAborted()
    try {
      let result
      if (binary) {
        const res = await fetch(path, { signal, cache: 'no-store' })
        if (!res.ok) throw Error((await res.json()).error)
        if (res.headers.get('content-type') !== 'application/octet-stream') throw Error('非预期的响应')
        result = await res.arrayBuffer()
      } else {
        result = await json(path, { signal })
      }
      signal.throwIfAborted()
      return result
    } catch (error) {
      if (!signal.aborted) onExpired(error)
      throw error
    }
  }

  async function mount(node, container) {
    // This check runs outside qiankun even on a hit in the module/instance pool.
    count('checks')
    await get(prefix + '/check')
    signal.throwIfAborted()
    const name = 'fl-' + node.nid + '-' + (++serial)
    const entry = new URL(packageBase(catalog, node) + 'index.html', location.origin)
    const sdk = Object.freeze({
      self: Object.freeze({ ...node, instance: name, exhibitId: catalog.exhibitId }),
      plugins: Object.freeze(catalog.nodes.filter(n => n.parentNid === node.nid && n.type === '插件')
        .map(n => Object.freeze({ nid: n.nid, title: n.articleName }))),
      mountPlugin(nid, slot) {
        signal.throwIfAborted()
        if (!container.contains(slot)) throw Error('挂载容器不属于当前应用')
        return mount(directPlugin(catalog.nodes, node.nid, nid), slot)
      },
      async readPackage() {
        const report = await get(new URL('report.json', entry))
        if (report.nid !== node.nid || report.versionId !== node.versionId) throw Error('验包身份不符')
        log(report.cached ? '复用摘要' : '检查文件', node.nid + ' · ' + report.assets.length + ' 个文件')
        return report
      },
      readStylesheet: () => get(new URL('stylesheet.bin', entry), true),
    })
    const handle = loadMicroApp(
      { name, entry: entry.href, container, props: { sdk } },
      {
        sandbox: { styleIsolation: true },
        // qiankun has already looked up its cache by now. Never repair a URL here.
        async fetch(input, init) {
          signal.throwIfAborted()
          const url = new URL(input instanceof Request ? input.url : input, location.href)
          if (!url.href.startsWith(new URL('.', entry).href)) throw Error('资源越出当前包目录')
          const ext = url.pathname.split('.').pop()
          if (['html', 'js', 'css'].includes(ext)) count(ext)
          const response = await fetch(input, init)
          if (response.status === 410 && !signal.aborted) onExpired(Error('会话已结束'))
          return response
        },
      },
    )
    handles.push({ handle, name })
    await handle.mountPromise
    signal.throwIfAborted()
    log('挂载', name + ' · ' + node.versionId)
  }

  return {
    mount: container => mount(root, container),
    release,
    async close() {
      controller.abort()
      const closing = release()
      // Parents register before children. Shutdown must reverse that order.
      for (const { handle, name } of handles.reverse()) {
        try {
          await handle.unload()
          log('销毁', name)
        } catch (error) {
          log('销毁失败', name + ' · ' + error.message)
        }
      }
      await closing
    },
  }
}
