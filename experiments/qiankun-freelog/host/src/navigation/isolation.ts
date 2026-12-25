import type { IsolationPlugin, IsolationPluginContext } from 'qiankun'
import { createSessionHistory } from './session.ts'

type Listen = (type: string, callback: EventListenerOrEventListenerObject, options?: boolean | AddEventListenerOptions) => void
const isLocal = (type: string) => type === 'popstate' || type === 'hashchange'

// 注册项可在 unloadApplication 后复用。配置对象、应用名和入口 URL 都不是实例身份。
export function isolateNavigation(): IsolationPlugin {
  const instances = new WeakMap<IsolationPluginContext['compartment'], ReturnType<typeof createBindings>>()
  return {
    name: 'freelog-instance-navigation',
    bootstrap(context) {
      const binding = createBindings()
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
function createBindings() {
  let events = new EventTarget()
  const handlers = new Map<string, EventListener>()
  const session = createSessionHistory(window.location.origin, ({ state }) => {
    events.dispatchEvent(new PopStateEvent('popstate', { state }))
  }, ({ oldURL, newURL }) => {
    events.dispatchEvent(new HashChangeEvent('hashchange', { oldURL, newURL }))
  })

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
  function installDocument({ compartment }: IsolationPluginContext) {
    const win = compartment.globalThis
    // 叠加在内置 document 视图之上，保留它的 head、body、createElement 和动态资源改写。
    documentView ??= new Proxy(win.document, {
      get(target, key) {
        if (key === 'defaultView') return win
        if (key === 'location') return session.location
        if (key === 'URL' || key === 'documentURI') return session.location.href
        return Reflect.get(target, key, target)
      },
      set(target, key, value) {
        if (key !== 'location') return Reflect.set(target, key, value, target)
        session.location.assign(value)
        return true
      },
    })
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
      return release
    },
    dispose() {
      release()
      session.dispose()
      documentView = undefined
    },
  }
}
