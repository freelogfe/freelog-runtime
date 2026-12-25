import type { IsolationPlugin, IsolationPluginContext } from 'qiankun'
import { createSessionHistory, type SessionOptions } from './session.ts'
import { bindDefaults } from './defaults.ts'

export interface NavigationOptions extends SessionOptions {
  inspect?: (view: WindowProxy) => void
}

type Listen = (type: string, callback: EventListenerOrEventListenerObject, options?: boolean | AddEventListenerOptions) => void
const isLocal = (type: string) => type === 'popstate' || type === 'hashchange'

// 注册项可在 unloadApplication 后复用。配置对象、应用名和入口 URL 都不是实例身份。
export function isolateNavigation(options: NavigationOptions = {}): IsolationPlugin {
  const instances = new WeakMap<IsolationPluginContext['compartment'], ReturnType<typeof createBindings>>()
  return {
    name: 'freelog-instance-navigation',
    bootstrap(context) {
      const binding = createBindings(options)
      instances.set(context.compartment, binding)
      return binding.bootstrap(context)
    },
    mount(context) {
      const binding = instances.get(context.compartment)
      if (!binding) throw Error('路由会话未初始化')
      return binding.mount(context)
    },
    dispose({ compartment }) {
      instances.get(compartment)?.dispose()
      instances.delete(compartment)
    },
  }
}

// 用实例闭包绑定异步访问，不从共享变量推断“当前应用”。
function createBindings(options: NavigationOptions) {
  let events = new EventTarget()
  const handlers = new Map<string, EventListener>()
  const session = createSessionHistory(window.location.origin, ({ state }) => {
    events.dispatchEvent(new PopStateEvent('popstate', { state }))
  }, ({ oldURL, newURL }) => {
    events.dispatchEvent(new HashChangeEvent('hashchange', { oldURL, newURL }))
  }, options)

  const handler = (type: string): PropertyDescriptor => ({
    configurable: true,
    get: () => handlers.get(type) ?? null,
    set(fn: EventListener | null) {
      const previous = handlers.get(type)
      if (previous) events.removeEventListener(type, previous)
      handlers.delete(type)
      if (typeof fn === 'function') {
        handlers.set(type, fn)
        events.addEventListener(type, fn)
      }
    },
  })

  // 内置 windowListener 会在 mount 时重新赋值。用稳定的入口接收新委托，
  // 让模块求值时已捕获的裸 addEventListener 也能沿用 qiankun 的非导航事件回收。
  function listener(key: 'addEventListener' | 'removeEventListener', initial: Listen): PropertyDescriptor {
    let delegate = initial
    const route: Listen = (type, callback, options) => {
      if (isLocal(type)) events[key](type, callback, options)
      else delegate(type, callback, options)
    }
    return { configurable: true, get: () => route, set: fn => { delegate = fn } }
  }

  let documentView: Document | undefined
  const documentFields = new Map<PropertyKey, unknown>()
  const lifetime = new AbortController()
  function installDocument({ compartment }: IsolationPluginContext) {
    const win = compartment.globalThis
    // 叠加在内置 document 视图之上，保留它的 head、body、createElement 和动态资源改写。
    if (!documentView) {
      const original = win.document
      // React 通过根节点的 ownerDocument 安装 selectionchange，root.unmount() 不会移除。
      // 让文档级订阅随隔间最终销毁，不修改宿主 Document 原型。
      const add: Listen = (type, listener, options) => {
        if (type !== 'selectionchange') return original.addEventListener(type, listener, options)
        const opts = typeof options === 'boolean' ? { capture: options } : options
        const signal = opts?.signal ? AbortSignal.any([opts.signal, lifetime.signal]) : lifetime.signal
        original.addEventListener(type, listener, { ...opts, signal })
      }
      documentView = new Proxy(original, {
        get(target, key) {
          if (key === 'addEventListener') return add
          if (documentFields.has(key)) return documentFields.get(key)
          if (key === 'defaultView') return win
          if (key === 'location') return session.location
          if (key === 'URL' || key === 'documentURI') return session.location.href
          return Reflect.get(target, key, target)
        },
        has: (target, key) => documentFields.has(key) || key in target,
        deleteProperty: (target, key) => documentFields.delete(key) || Reflect.deleteProperty(target, key),
        set(target, key, value) {
          // 同一份 React 包为每个根声明文档监听标记，留在本实例，避免卸载后残留到真实文档。
          if (documentFields.has(key) || !(key in target)) {
            documentFields.set(key, value)
            return true
          }
          if (key !== 'location') return Reflect.set(target, key, value, target)
          session.location.assign(value)
          return true
        },
      })
    }
    compartment.defineUnshadowableGlobals({
      document: { value: documentView, configurable: true, enumerable: true },
    })
  }
  function release() {
    session.pause()
    events = new EventTarget()
    handlers.clear()
    return async () => session.resume()
  }

  return {
    bootstrap(context: IsolationPluginContext) {
      const win = context.compartment.globalThis
      const dispatch = win.dispatchEvent
      context.compartment.defineUnshadowableGlobals({
        navigation: { get: () => window.navigation ? session.navigation : undefined, configurable: true },
        history: { get: () => session.history, configurable: true, enumerable: true },
        location: {
          get: () => session.location, set: session.location.assign, configurable: true, enumerable: true,
        },
        addEventListener: listener('addEventListener', win.addEventListener),
        removeEventListener: listener('removeEventListener', win.removeEventListener),
        dispatchEvent: { configurable: true, value: (event: Event) =>
          isLocal(event.type) ? events.dispatchEvent(event) : dispatch(event) },
        onpopstate: handler('popstate'),
        onhashchange: handler('hashchange'),
      })
      installDocument(context)
      return release
    },
    mount(context: IsolationPluginContext) {
      // 热挂载时内置插件会重新定义 document。
      installDocument(context)
      session.resume()
      const container = context.getContainer()
      if (!container) throw Error('插件没有导航容器')
      // HTML Entry 顶层带 id 的应用根与脚本使用同一文档视图，后代节点保持原生行为。
      const roots = [...container.querySelectorAll(':scope > [id]')].filter(element =>
        !Object.hasOwn(element, 'ownerDocument') && Object.isExtensible(element))
      for (const root of roots) Object.defineProperty(root, 'ownerDocument', { configurable: true, value: documentView })
      options.inspect?.(context.compartment.globalThis)
      const unbind = bindDefaults(container, session, reason => options.report?.(reason))
      return () => {
        unbind()
        for (const root of roots) {
          if (root.ownerDocument === documentView) Reflect.deleteProperty(root, 'ownerDocument')
        }
        return release()
      }
    },
    dispose() {
      release()
      lifetime.abort()
      documentFields.clear()
      session.dispose()
      documentView = undefined
    },
  }
}
