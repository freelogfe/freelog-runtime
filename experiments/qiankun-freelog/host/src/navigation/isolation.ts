import type { IsolationPlugin, IsolationPluginContext } from 'qiankun'
import { createSessionHistory, type SessionOptions } from './session.ts'
import { bindDefaults } from './defaults.ts'
import { createOwnership, type Listen } from '../dom/ownership.ts'

export interface NavigationOptions extends SessionOptions {
  native?: boolean
  inspect?: (view: WindowProxy, compartment: IsolationPluginContext['compartment']) => void
}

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
  const session = options.native ? undefined : createSessionHistory(window.location.origin, ({ state }) => {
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
  const dom = createOwnership()
  const delegate = { addEventListener: window.addEventListener.bind(window) as Listen,
    removeEventListener: window.removeEventListener.bind(window) as Listen }
  function listener(key: keyof typeof delegate, scoped: Listen): PropertyDescriptor {
    const route: Listen = (type, callback, options) => {
      if (session && isLocal(type)) events[key](type, callback, options)
      else scoped(type, callback, options)
    }
    return { configurable: true, get: () => route, set: fn => { delegate[key] = fn } }
  }

  let documentView: Document | undefined
  const documentFields = new Map<PropertyKey, unknown>()
  const documentHandlers = new Map<string, EventListener>()
  const isEventField = (key: PropertyKey): key is `on${string}` =>
    typeof key === 'string' && key.startsWith('on') && key in document
  function installDocument({ compartment }: IsolationPluginContext) {
    const win = compartment.globalThis
    // 叠加在内置 document 视图之上，保留它的 head、body、createElement 和动态资源改写。
    if (!documentView) {
      const original = win.document
      let listeners: ReturnType<typeof dom.globals>
      documentView = new Proxy(original, {
        get(target, key) {
          if (key === 'addEventListener' || key === 'removeEventListener') return listeners[key]
          if (isEventField(key)) return documentHandlers.get(key) ?? null
          if (documentFields.has(key)) return documentFields.get(key)
          if (key === 'defaultView') return win
          if (session && key === 'location') return session.location
          if (session && (key === 'URL' || key === 'documentURI')) return session.location.href
          return dom.get(target, key)
        },
        has: (target, key) => documentFields.has(key) || key in target,
        deleteProperty: (target, key) => documentFields.delete(key) || Reflect.deleteProperty(target, key),
        set(target, key, value) {
          // document.onkeydown 等单槽处理器不能写穿到真实文档。更新函数时保留注册次序。
          if (isEventField(key)) {
            const type = key.slice(2)
            const previous = documentHandlers.has(key)
            if (typeof value === 'function') {
              documentHandlers.set(key, value)
              if (!previous) listeners.addEventListener(type, handleDocumentEvent)
            } else {
              documentHandlers.delete(key)
              if (previous) listeners.removeEventListener(type, handleDocumentEvent)
            }
            return true
          }
          // 同一份 React 包为每个根声明文档监听标记，留在本实例，避免卸载后残留到真实文档。
          if (documentFields.has(key) || !(key in target)) {
            documentFields.set(key, value)
            return true
          }
          if (!session || key !== 'location') return Reflect.set(target, key, value, target)
          session.location.assign(value)
          return true
        },
      })
      function handleDocumentEvent(event: Event) {
        const callback = documentHandlers.get('on' + event.type)
        const result: unknown = callback?.call(documentView, event)
        if (result === false) event.preventDefault()
      }
      listeners = dom.globals(documentView, original)
      dom.document(documentView)
    }
    compartment.defineUnshadowableGlobals({
      document: { value: documentView, configurable: true, enumerable: true },
    })
  }
  function release() {
    session?.pause()
    events = new EventTarget()
    handlers.clear()
    documentHandlers.clear()
    return async () => session?.resume()
  }

  return {
    bootstrap(context: IsolationPluginContext) {
      const container = context.getContainer()
      if (container) dom.register(container)
      const win = context.compartment.globalThis
      const dispatch = win.dispatchEvent
      delegate.addEventListener = win.addEventListener
      delegate.removeEventListener = win.removeEventListener
      const scoped = dom.globals(win, delegate)
      context.compartment.defineUnshadowableGlobals({
        addEventListener: listener('addEventListener', scoped.addEventListener),
        removeEventListener: listener('removeEventListener', scoped.removeEventListener),
      })
      if (session) context.compartment.defineUnshadowableGlobals({
        navigation: { get: () => window.navigation ? session.navigation : undefined, configurable: true },
        history: { get: () => session.history, configurable: true, enumerable: true },
        location: {
          get: () => session.location, set: session.location.assign, configurable: true, enumerable: true,
        },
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
      session?.resume()
      const container = context.getContainer()
      if (!container) throw Error('插件没有导航容器')
      const layer = dom.attach(container, context.appName)
      options.inspect?.(context.compartment.globalThis, context.compartment)
      const unbind = session && bindDefaults(container, session, reason => options.report?.(reason))
      const unbindLayer = session && bindDefaults(layer, session, reason => options.report?.(reason))
      return () => {
        unbind?.()
        unbindLayer?.()
        dom.detach()
        return release()
      }
    },
    dispose() {
      release()
      dom.dispose()
      documentFields.clear()
      session?.dispose()
      documentView = undefined
    },
  }
}
